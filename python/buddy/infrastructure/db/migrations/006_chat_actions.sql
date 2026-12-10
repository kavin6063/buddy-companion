-- task | alarm | interval (any task repeating every N minutes) | water
ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'task';
-- how many times an undismissed alarm has rung
ALTER TABLE tasks ADD COLUMN alarm_rings INTEGER NOT NULL DEFAULT 0;

UPDATE tasks SET kind = 'water' WHERE water_interval_min > 0;

-- chat drafts waiting for answers or approval (create / delete)
CREATE TABLE IF NOT EXISTS pending_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  task_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_status ON pending_actions(status, updated_at);
