const { pool } = require("../Db");
const ApiError = require("../utils/ApiError");
const monitoring = require("./monitoringService");
const { getMachineStats, getDeployedVersion } = require("./systemStatusService");

// The Health page's history past a restart (migration 038). monitoringService.js keeps the
// live hour in memory; once a minute the minutes that have finished, and the server errors
// since the last copy, are written here. Runs on the cloud only: a register has no admin
// console. If the migration isn't applied yet, the copy is skipped (logged once) and the
// page says the history isn't set up — the server itself carries on as before.

const FLUSH_MS = 60 * 1000;
const RETENTION_DAYS = 30;
const MISSING_TABLE = "42P01";

let lastSavedKey = Math.floor(Date.now() / 60000) - 1;
let warnedMissing = false;

const handleFailure = (err, what) => {
  if (err.code === MISSING_TABLE) {
    if (!warnedMissing) console.warn("Health history isn't saved: apply migrations/038_health_history.sql");
    warnedMissing = true;
  } else {
    console.error(`Saving ${what} failed:`, err.message);
  }
};

const saveMinutes = async () => {
  const rows = monitoring.finishedMinutesAfter(lastSavedKey);
  if (!rows.length) return;
  // The machine is sampled now and stamped on the minutes copied now — one, normally.
  const machine = await getMachineStats();
  const rss = process.memoryUsage().rss;
  const loopP99 = monitoring.eventLoopP99();
  const column = (pick) => rows.map(pick);
  // A restart within the same minute writes that minute twice: the two halves add up.
  await pool.query(
    `INSERT INTO health_minutes
       (minute, requests, client_errors, server_errors, p50_ms, p95_ms, rss_bytes, load_1m, memory_used_percent, event_loop_p99_ms)
     SELECT to_timestamp(k * 60), r, c, s, p50, p95, $7, $8, $9, $10
     FROM unnest($1::bigint[], $2::int[], $3::int[], $4::int[], $5::real[], $6::real[]) AS t(k, r, c, s, p50, p95)
     ON CONFLICT (minute) DO UPDATE SET
       requests = health_minutes.requests + EXCLUDED.requests,
       client_errors = health_minutes.client_errors + EXCLUDED.client_errors,
       server_errors = health_minutes.server_errors + EXCLUDED.server_errors,
       p95_ms = GREATEST(health_minutes.p95_ms, EXCLUDED.p95_ms)`,
    [
      column((m) => m.key),
      column((m) => m.requests),
      column((m) => m.clientErrors),
      column((m) => m.serverErrors),
      column((m) => m.p50),
      column((m) => m.p95),
      rss,
      Math.round(machine.load.load1 * 100) / 100,
      machine.memory.usedPercent,
      loopP99,
    ]
  );
  lastSavedKey = rows[rows.length - 1].key;
};

const saveErrors = async () => {
  const errors = monitoring.takeUnsavedErrors();
  if (!errors.length) return;
  const column = (pick) => errors.map(pick);
  await pool.query(
    `INSERT INTO health_events (at, kind, method, path, status, message, shop_id, user_id)
     SELECT at, 'server_error', m, p, s, msg, shop, usr
     FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::int[], $5::text[], $6::int[], $7::int[])
       AS t(at, m, p, s, msg, shop, usr)`,
    [
      column((e) => e.at),
      column((e) => e.method || null),
      column((e) => e.path || null),
      column((e) => e.status || null),
      column((e) => e.message || null),
      column((e) => e.shopId || null),
      column((e) => e.userId || null),
    ]
  );
};

const flush = async () => {
  await saveMinutes().catch((err) => handleFailure(err, "health minutes"));
  await saveErrors().catch((err) => handleFailure(err, "server errors"));
};

const recordStart = async () => {
  const version = await getDeployedVersion();
  await pool
    .query(`INSERT INTO health_events (kind, details) VALUES ('start', $1)`, [
      { commit: version.shortCommit || null, ref: version.ref || null, subject: version.subject || null, node: process.version },
    ])
    .catch((err) => handleFailure(err, "the server start"));
};

const startHealthHistory = () => {
  if (process.env.POS_RUNTIME === "device") return;
  recordStart();
  setInterval(flush, FLUSH_MS).unref();
};

// For maintenanceSweep.js.
const purgeOldHealthHistory = async () => {
  const [minutes, events] = await Promise.all([
    pool.query(`DELETE FROM health_minutes WHERE minute < NOW() - make_interval(days => $1)`, [RETENTION_DAYS]),
    pool.query(`DELETE FROM health_events WHERE at < NOW() - make_interval(days => $1)`, [RETENTION_DAYS]),
  ]);
  return { minutes: minutes.rowCount, events: events.rowCount };
};

// What each range shows: how far back, and how wide one point on the chart is.
const RANGES = {
  "24h": { span: "24 hours", bucket: "15 minutes", minutes: 24 * 60 },
  "7d": { span: "7 days", bucket: "2 hours", minutes: 7 * 24 * 60 },
  "30d": { span: "30 days", bucket: "6 hours", minutes: 30 * 24 * 60 },
};

const getHealthHistory = async (range = "24h") => {
  const r = RANGES[range];
  if (!r) throw new ApiError(400, `Range must be one of ${Object.keys(RANGES).join(", ")}`);
  try {
    const [series, totals, starts, errors] = await Promise.all([
      pool.query(
        `SELECT date_bin($2::interval, minute, TIMESTAMPTZ '2000-01-01') AS at,
                SUM(requests)::int AS requests, SUM(server_errors)::int AS server_errors,
                SUM(client_errors)::int AS client_errors, MAX(p95_ms) AS p95,
                ROUND(AVG(load_1m)::numeric, 2)::float AS load, MAX(memory_used_percent) AS memory_percent,
                MAX(rss_bytes)::bigint AS rss_bytes, COUNT(*)::int AS minutes_up
         FROM health_minutes WHERE minute >= NOW() - $1::interval
         GROUP BY 1 ORDER BY 1`,
        [r.span, r.bucket]
      ),
      pool.query(
        `SELECT COALESCE(SUM(requests), 0)::bigint AS requests, COALESCE(SUM(server_errors), 0)::int AS server_errors,
                COUNT(*)::int AS minutes_up, MIN(minute) AS first_minute
         FROM health_minutes WHERE minute >= NOW() - $1::interval`,
        [r.span]
      ),
      pool.query(
        `SELECT at, details FROM health_events WHERE kind = 'start' AND at >= NOW() - $1::interval ORDER BY at DESC LIMIT 25`,
        [r.span]
      ),
      pool.query(
        `SELECT message, method, path, COUNT(*)::int AS count, MAX(at) AS last_at
         FROM health_events WHERE kind = 'server_error' AND at >= NOW() - $1::interval
         GROUP BY message, method, path ORDER BY count DESC, last_at DESC LIMIT 10`,
        [r.span]
      ),
    ]);
    const t = totals.rows[0];
    // Uptime counts from the first minute on record, so a fresh install isn't "down" for the
    // days before it existed.
    const expected = t.first_minute ? Math.min(r.minutes, Math.ceil((Date.now() - new Date(t.first_minute)) / 60000)) : 0;
    return {
      available: true,
      range,
      bucket: r.bucket,
      series: series.rows.map((row) => ({ ...row, rss_bytes: row.rss_bytes == null ? null : Number(row.rss_bytes) })),
      totals: {
        requests: Number(t.requests),
        serverErrors: t.server_errors,
        errorRatePercent: Number(t.requests) ? Math.round((t.server_errors / Number(t.requests)) * 1000) / 10 : 0,
        uptimePercent: expected ? Math.min(100, Math.round((t.minutes_up / expected) * 1000) / 10) : null,
        since: t.first_minute,
      },
      starts: starts.rows,
      topErrors: errors.rows,
    };
  } catch (err) {
    if (err.code === MISSING_TABLE) {
      return { available: false, reason: "Apply migration 038_health_history.sql to keep health history across restarts." };
    }
    throw err;
  }
};

module.exports = { startHealthHistory, purgeOldHealthHistory, getHealthHistory, flushHealthHistory: flush };
