const zlib = require("zlib");
const { once } = require("events");
const { finished } = require("stream/promises");
const { pool } = require("../Db");
const ApiError = require("../utils/ApiError");
const { shopReferences } = require("../utils/shopTables");

// Downloads for the admin console: one shop's data (to hand to its owner, or keep before
// deleting the shop), and a full backup of the whole database. Both are gzipped JSON:
//
//   { "format": "pos-export", "kind": "shop" | "full", "exportedAt": ..., ...,
//     "tables": { "<table>": [ {row}, ... ], ... }, "rowCounts": { "<table>": n, ... } }
//
// Streamed table by table through a cursor, inside one read-only REPEATABLE READ transaction:
// every table is read from the same moment, and memory stays flat however big the shop is.

const FORMAT_VERSION = 1;
const BATCH_ROWS = 1000;
const LAST_BACKUP_KEY = "last_full_backup";
// Kept out of a shop's export: secrets that would let whoever holds the file sign in, and the
// admin's own notes about the shop. A full backup keeps everything, so it can be restored.
const SECRET_COLUMNS = new Set(["password_hash", "token_hash"]);
const NOT_THE_SHOPS = new Set(["admin_audit_log"]);

const columnsOf = async (client, table, omit) => {
  const { rows } = await client.query(
    `SELECT quote_ident(attname) AS name, attname AS raw FROM pg_attribute
     WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`,
    [table]
  );
  return rows.filter((c) => !omit.has(c.raw)).map((c) => c.name).join(", ");
};

// Writes the export to `res`. Errors before the first byte become a normal JSON error; after
// that the response is cut off, so a broken download can't pass for a complete one.
const streamExport = async (res, { filename, meta, plan }) => {
  const client = await pool.connect();
  let gzip;
  // The admin closing the tab (or the connection dropping) ends the export at once: a write
  // waiting for the network to drain would otherwise wait forever, holding the connection.
  const cancelled = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) cancelled.abort(new Error("The download was cancelled"));
  };
  res.on("close", onClose);
  const write = async (chunk) => {
    cancelled.signal.throwIfAborted();
    if (!gzip.write(chunk)) await once(gzip, "drain", { signal: cancelled.signal });
  };
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tables = await plan(client);

    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");
    gzip = zlib.createGzip();
    gzip.pipe(res);

    const head = JSON.stringify({ format: "pos-export", formatVersion: FORMAT_VERSION, exportedAt: new Date(), ...meta });
    await write(`${head.slice(0, -1)},"tables":{`);
    const rowCounts = {};
    for (const [index, t] of tables.entries()) {
      await write(`${index ? "," : ""}${JSON.stringify(t.name)}:[`);
      await client.query(`DECLARE export_rows NO SCROLL CURSOR FOR ${t.sql}`, t.params || []);
      let count = 0;
      for (;;) {
        const { rows } = await client.query(`FETCH ${BATCH_ROWS} FROM export_rows`);
        if (!rows.length) break;
        await write(`${count ? "," : ""}${rows.map((r) => JSON.stringify(r)).join(",")}`);
        count += rows.length;
      }
      await client.query("CLOSE export_rows");
      await write("]");
      rowCounts[t.name] = count;
    }
    await write(`},"rowCounts":${JSON.stringify(rowCounts)}}`);
    await client.query("COMMIT");
    gzip.end();
    await finished(res);
    return { rowCounts, rows: Object.values(rowCounts).reduce((a, b) => a + b, 0) };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (!gzip) throw err instanceof ApiError ? err : new ApiError(500, err.message);
    if (!cancelled.signal.aborted) console.error("Export stopped part-way:", err.message);
    gzip.destroy();
    res.destroy(err);
    return null;
  } finally {
    res.off("close", onClose);
    client.release();
  }
};

const fileStamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

// One shop's rows from every table that points at it, plus the shop itself.
const exportShop = async (res, shopId) => {
  const { rows } = await pool.query(`SELECT id, name, slug FROM shops WHERE id = $1`, [shopId]);
  const shop = rows[0];
  if (!shop) throw new ApiError(404, "Shop not found");
  const result = await streamExport(res, {
    filename: `shop-${shop.slug || shop.id}-${fileStamp()}.json.gz`,
    meta: { kind: "shop", shop },
    plan: async (client) => {
      const refs = (await shopReferences(client)).filter((r) => !NOT_THE_SHOPS.has(r.table));
      const tables = [{ name: "shops", sql: `SELECT * FROM shops WHERE id = $1`, params: [shopId] }];
      for (const { table, column } of refs) {
        const columns = await columnsOf(client, table, SECRET_COLUMNS);
        tables.push({ name: table, sql: `SELECT ${columns} FROM ${table} WHERE ${column} = $1`, params: [shopId] });
      }
      return tables;
    },
  });
  return result && { shop, ...result };
};

// Every table in the app's schema, whole. On Supabase's free plan this is the only backup there
// is, so when one finishes it's noted, and the Health page warns once the last is a week old.
const exportFullBackup = async (res, userId) => {
  const result = await streamExport(res, {
    filename: `pos-full-backup-${fileStamp()}.json.gz`,
    meta: { kind: "full" },
    plan: async (client) => {
      const { rows } = await client.query(
        `SELECT c.oid::regclass::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND NOT c.relispartition ORDER BY 1`
      );
      return rows.map((r) => ({ name: r.name, sql: `SELECT * FROM ${r.name}` }));
    },
  });
  if (result) {
    const record = { at: new Date(), by: userId, rows: result.rows, tables: Object.keys(result.rowCounts).length };
    await pool.query(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [LAST_BACKUP_KEY, JSON.stringify(record)]
    );
  }
  return result;
};

const getLastFullBackup = async () => {
  const { rows } = await pool.query(`SELECT value FROM platform_settings WHERE key = $1`, [LAST_BACKUP_KEY]);
  try {
    return rows[0] ? JSON.parse(rows[0].value) : null;
  } catch {
    return null;
  }
};

module.exports = { exportShop, exportFullBackup, getLastFullBackup };
