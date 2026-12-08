-- Health history that outlives a restart, for the admin console's Health page
-- (Sevices/healthHistoryService.js). The live numbers stay in the server's memory
-- (monitoringService.js); once a minute the finished minutes are copied here.
--
--   health_minutes   one row per minute the server was up: its requests, errors and response
--                    times, plus the machine's load and memory at that point. Kept 30 days
--                    (maintenanceSweep.js), about 43,000 small rows at most.
--   health_events    server starts (with the commit that started) and server errors (5xx, with
--                    the message the server logged). Kept 30 days too. shop_id/user_id are plain
--                    ids, not foreign keys: a log line outlives the shop or user it names.
--
-- Platform-only, like login_events: RLS on and no pos_app grant, so no shop request can read them.

CREATE TABLE IF NOT EXISTS health_minutes (
  minute              TIMESTAMPTZ PRIMARY KEY,
  requests            INTEGER NOT NULL,
  client_errors       INTEGER NOT NULL,
  server_errors       INTEGER NOT NULL,
  p50_ms              REAL,
  p95_ms              REAL,
  rss_bytes           BIGINT,
  load_1m             REAL,
  memory_used_percent REAL,
  event_loop_p99_ms   REAL
);
ALTER TABLE health_minutes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS health_events (
  id       BIGSERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  kind     TEXT NOT NULL,
  method   TEXT,
  path     TEXT,
  status   INTEGER,
  message  TEXT,
  shop_id  INTEGER,
  user_id  INTEGER,
  details  JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT health_events_kind_check CHECK (kind IN ('start', 'server_error'))
);
CREATE INDEX IF NOT EXISTS idx_health_events_kind_at ON health_events (kind, at DESC);
CREATE INDEX IF NOT EXISTS idx_health_events_at ON health_events (at);
ALTER TABLE health_events ENABLE ROW LEVEL SECURITY;
