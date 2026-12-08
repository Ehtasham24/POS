const { pool } = require("../Db");
const ApiError = require("../utils/ApiError");
const { parsePaging, pagedResult } = require("../utils/pagination");

// The admin console's cross-shop lookups: every shop user in one list (the Users page), and
// the quick search behind Ctrl+K. Platform-wide on purpose: admin routes run outside any
// shop's context (adminRoutes.js), so these read across shops, like the rest of adminService.

// "%term%" for ILIKE, with the user's own % and _ taken literally.
const likePattern = (term) => `%${String(term).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
// Phone numbers and CNICs are typed with and without dashes or spaces: compare digits only.
const digitsOf = (term) => String(term).replace(/\D/g, "");

const ROLES = new Set(["owner", "cashier"]);
const STATUSES = new Set(["active", "inactive"]);
const SORTS = {
  name: "u.display_name ASC, u.id",
  recent: "ua.last_active_at DESC NULLS LAST, u.id",
  newest: "u.created_at DESC, u.id DESC",
};

const listAllUsers = async (query = {}) => {
  const paging = parsePaging(query, { defaultSize: 25, maxSize: 100 });
  const where = ["u.role <> 'superadmin'"];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  const search = String(query.search || "").trim();
  if (search) {
    const like = add(likePattern(search));
    const clauses = [`u.username ILIKE ${like}`, `u.display_name ILIKE ${like}`, `u.email ILIKE ${like}`, `s.name ILIKE ${like}`];
    const digits = digitsOf(search);
    if (digits.length >= 3) {
      const d = add(`%${digits}%`);
      clauses.push(`regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g') LIKE ${d}`);
      clauses.push(`regexp_replace(COALESCE(u.cnic, ''), '\\D', '', 'g') LIKE ${d}`);
    }
    where.push(`(${clauses.join(" OR ")})`);
  }
  if (query.role) {
    if (!ROLES.has(query.role)) throw new ApiError(400, "Role must be owner or cashier");
    where.push(`u.role = ${add(query.role)}`);
  }
  if (query.status) {
    if (!STATUSES.has(query.status)) throw new ApiError(400, "Status must be active or inactive");
    where.push(`u.is_active = ${query.status === "active"}`);
  }
  if (query.shopId) {
    const shopId = parseInt(query.shopId, 10);
    if (!Number.isInteger(shopId) || shopId < 1) throw new ApiError(400, "Invalid shop");
    where.push(`u.shop_id = ${add(shopId)}`);
  }
  const order = SORTS[query.sort] || SORTS.recent;

  const { rows } = await pool.query(
    `SELECT u.id, u.username, u.display_name, u.role, u.is_active, u.created_at, u.phone, u.email, u.cnic,
            u.must_change_password, u.shop_id, s.name AS shop_name, s.is_active AS shop_is_active,
            ua.last_active_at, d.name AS last_active_device,
            (SELECT MAX(e.created_at) FROM login_events e WHERE e.user_id = u.id AND e.outcome = 'success') AS last_login_at,
            COUNT(*) OVER () AS total_count
     FROM users u
     JOIN shops s ON s.id = u.shop_id
     LEFT JOIN user_activity ua ON ua.user_id = u.id
     LEFT JOIN devices d ON d.id = ua.device_id
     WHERE ${where.join(" AND ")}
     ORDER BY ${order}
     LIMIT ${add(paging.pageSize)} OFFSET ${add(paging.offset)}`,
    params
  );
  const result = pagedResult(rows, paging);
  // Headline numbers for the page, unfiltered.
  const { rows: totals } = await pool.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE u.is_active)::int AS active,
            COUNT(*) FILTER (WHERE u.role = 'owner')::int AS owners,
            COUNT(*) FILTER (WHERE ua.last_active_at >= NOW() AT TIME ZONE 'UTC' - INTERVAL '7 days')::int AS active_this_week,
            COUNT(*) FILTER (WHERE u.must_change_password)::int AS must_change_password
     FROM users u LEFT JOIN user_activity ua ON ua.user_id = u.id
     WHERE u.role <> 'superadmin'`
  );
  return { ...result, totals: totals[0] };
};

const SEARCH_LIMIT = 6;

// Ctrl+K: shops by name, slug or id; users by name, username, phone, CNIC or email; tickets by
// title or number. Each list is short — it's for jumping somewhere, not browsing.
const globalSearch = async (q) => {
  const term = String(q || "").trim();
  if (term.length < 2) return { shops: [], users: [], tickets: [] };
  const like = likePattern(term);
  const digits = digitsOf(term);
  const asId = /^#?\d+$/.test(term) ? parseInt(term.replace("#", ""), 10) : null;
  const phoneLike = digits.length >= 3 ? `%${digits}%` : null;

  const [shops, users, tickets] = await Promise.all([
    pool.query(
      `SELECT id, name, slug, tier, is_active FROM shops
       WHERE name ILIKE $1 OR slug ILIKE $1 OR id = $2
       ORDER BY (id = $2) DESC, (name ILIKE $3) DESC, name LIMIT ${SEARCH_LIMIT}`,
      [like, asId, likePattern(term).slice(1)]
    ),
    pool.query(
      `SELECT u.id, u.username, u.display_name, u.role, u.is_active, u.phone, u.shop_id, s.name AS shop_name
       FROM users u JOIN shops s ON s.id = u.shop_id
       WHERE u.role <> 'superadmin' AND (
         u.username ILIKE $1 OR u.display_name ILIKE $1 OR u.email ILIKE $1
         OR ($2::text IS NOT NULL AND (regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g') LIKE $2
                                   OR regexp_replace(COALESCE(u.cnic, ''), '\\D', '', 'g') LIKE $2)))
       ORDER BY u.is_active DESC, u.display_name LIMIT ${SEARCH_LIMIT}`,
      [like, phoneLike]
    ),
    pool.query(
      `SELECT t.id, t.title, t.kind, t.status, t.last_event_at, s.name AS shop_name
       FROM support_tickets t JOIN shops s ON s.id = t.shop_id
       WHERE t.title ILIKE $1 OR t.id = $2
       ORDER BY (t.id = $2) DESC, t.last_event_at DESC LIMIT ${SEARCH_LIMIT}`,
      [like, asId]
    ),
  ]);
  return { shops: shops.rows, users: users.rows, tickets: tickets.rows };
};

module.exports = { listAllUsers, globalSearch };
