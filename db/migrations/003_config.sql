-- 003_config.sql — scheduler-wide settings, previously hard-coded in
-- server.js/scheduler.js (e.g. MAX_ROLLS=144). Key/value keeps this trivial
-- to extend without a schema change; values are parsed by config.js.
CREATE TABLE IF NOT EXISTS scheduler_config (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO scheduler_config (key, value) VALUES
  ('aging_max_rolls', '144'),
  ('idle_timeout_minutes', '30')
ON CONFLICT (key) DO NOTHING;
