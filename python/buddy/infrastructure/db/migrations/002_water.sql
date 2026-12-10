ALTER TABLE tasks ADD COLUMN water_interval_min INTEGER;
ALTER TABLE tasks ADD COLUMN water_snooze_min INTEGER;

CREATE TABLE IF NOT EXISTS water_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  logged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_water_logs_time ON water_logs(logged_at);
