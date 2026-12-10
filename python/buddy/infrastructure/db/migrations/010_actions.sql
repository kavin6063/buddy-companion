-- The unified action system: what (actions), when (schedules), each due moment (occurrences), each alert (deliveries).
-- Existing tasks move over with the same ids, so chat drafts (pending_actions.task_id) still point at them.
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('task', 'reminder', 'alarm')),
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 2,
  emoji TEXT,
  alert_style TEXT CHECK (alert_style IN ('swing', 'walk', 'random', 'bubble')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_actions_status ON actions(status);

-- one schedule per action; no row = a to-do without a date
CREATE TABLE IF NOT EXISTS schedules (
  action_id INTEGER PRIMARY KEY REFERENCES actions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('once', 'repeat', 'interval')),
  -- once: the due moment; repeat: the first one (anchors "every 2 weeks" / "monthly on the 31st")
  at TEXT,
  -- repeat: local wall time "HH:mm", so 09:00 stays 09:00 across DST
  local_time TEXT,
  freq TEXT CHECK (freq IN ('daily', 'weekly', 'monthly', 'yearly')),
  every INTEGER NOT NULL DEFAULT 1,
  -- weekly: "MO,WE,FR"
  byday TEXT NOT NULL DEFAULT '',
  until_at TEXT,
  every_min INTEGER,
  active_start TEXT,
  active_end TEXT,
  -- minutes before the due time to alert; NULL = never alert
  lead_min INTEGER,
  snooze_min INTEGER,
  missed_policy TEXT CHECK (missed_policy IN ('skip', 'notify_once', 'fire_if_recent'))
);

CREATE TABLE IF NOT EXISTS occurrences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  scheduled_for TEXT NOT NULL,
  fire_at TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'firing', 'ringing', 'snoozed', 'done', 'dismissed', 'skipped', 'missed')),
  rings INTEGER NOT NULL DEFAULT 0,
  fired_at TEXT,
  resolved_at TEXT,
  -- the same due moment can never be created twice, however many ticks or windows race
  UNIQUE (action_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS idx_occ_due ON occurrences(state, fire_at);
CREATE INDEX IF NOT EXISTS idx_occ_resolved ON occurrences(state, resolved_at);

CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurrence_id INTEGER NOT NULL REFERENCES occurrences(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('scene', 'bubble', 'notification', 'overdue', 'missed')),
  nudge_id TEXT NOT NULL,
  outcome TEXT,
  at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_deliveries_once ON deliveries(occurrence_id, channel, nudge_id);

INSERT OR IGNORE INTO actions (id, type, title, notes, tags, priority, emoji, alert_style, status, created_at, completed_at)
SELECT id,
  CASE WHEN kind = 'alarm' THEN 'alarm' WHEN water_interval_min > 0 THEN 'reminder' ELSE 'task' END,
  title, description, tags, priority, emoji,
  CASE WHEN alert_style IN ('swing', 'walk', 'random', 'bubble') THEN alert_style END,
  CASE WHEN status = 'done' THEN 'done' WHEN water_interval_min > 0 AND remind_at IS NULL THEN 'paused' ELSE 'active' END,
  created_at, completed_at
FROM tasks;

-- interval reminders: the old quiet hours become active hours (quiet 22:00–08:00 = active 08:00–22:00)
INSERT OR IGNORE INTO schedules (action_id, kind, every_min, active_start, active_end, lead_min, snooze_min)
SELECT id, 'interval', water_interval_min, quiet_end, quiet_start, 0, water_snooze_min
FROM tasks WHERE water_interval_min > 0;

-- calendar repeats; INTERVAL and BYDAY are filled in by fixupLegacyRules() (db/models/schedules.ts)
INSERT OR IGNORE INTO schedules (action_id, kind, at, local_time, freq, lead_min)
SELECT id, 'repeat', due_date, strftime('%H:%M', due_date, 'localtime'),
  CASE
    WHEN upper(recurring) LIKE '%FREQ=DAILY%' THEN 'daily'
    WHEN upper(recurring) LIKE '%FREQ=WEEKLY%' THEN 'weekly'
    WHEN upper(recurring) LIKE '%FREQ=MONTHLY%' THEN 'monthly'
    ELSE 'yearly'
  END,
  CASE WHEN remind_at IS NULL THEN NULL ELSE max(0, CAST(round((julianday(due_date) - julianday(remind_at)) * 1440) AS INTEGER)) END
FROM tasks
WHERE coalesce(water_interval_min, 0) <= 0 AND due_date IS NOT NULL AND upper(recurring) LIKE '%FREQ=%';

-- one-offs: a due date (with its lead time), or just a reminder time
INSERT OR IGNORE INTO schedules (action_id, kind, at, lead_min)
SELECT id, 'once', coalesce(due_date, remind_at),
  CASE
    WHEN due_date IS NULL THEN 0
    WHEN remind_at IS NULL THEN NULL
    ELSE max(0, CAST(round((julianday(due_date) - julianday(remind_at)) * 1440) AS INTEGER))
  END
FROM tasks
WHERE coalesce(water_interval_min, 0) <= 0 AND coalesce(due_date, remind_at) IS NOT NULL AND NOT (due_date IS NOT NULL AND upper(coalesce(recurring, '')) LIKE '%FREQ=%');

-- the open occurrence of every scheduled, unfinished row
INSERT OR IGNORE INTO occurrences (action_id, scheduled_for, fire_at, state, rings)
SELECT t.id,
  CASE WHEN t.water_interval_min > 0 THEN t.remind_at ELSE coalesce(t.due_date, t.remind_at) END,
  CASE WHEN t.reminded = 1 THEN NULL ELSE coalesce(t.snoozed_until, t.remind_at) END,
  CASE WHEN t.reminded = 1 THEN 'dismissed' WHEN t.status = 'snoozed' THEN 'snoozed' ELSE 'pending' END,
  t.alarm_rings
FROM tasks t JOIN schedules s ON s.action_id = t.id
WHERE t.status != 'done' AND (s.kind != 'interval' OR t.remind_at IS NOT NULL);

-- finished rows keep their history (completion stats, mood correlations)
INSERT OR IGNORE INTO occurrences (action_id, scheduled_for, state, resolved_at)
SELECT id, coalesce(due_date, completed_at, created_at), 'done', coalesce(completed_at, created_at)
FROM tasks WHERE status = 'done';

-- water logs point at actions now (same ids); the old foreign key would block logs for new actions
CREATE TABLE IF NOT EXISTS water_logs_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id INTEGER,
  logged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO water_logs_v2 (id, action_id, logged_at) SELECT id, task_id, logged_at FROM water_logs;
DROP TABLE water_logs;
ALTER TABLE water_logs_v2 RENAME TO water_logs;
CREATE INDEX IF NOT EXISTS idx_water_logs_time ON water_logs(logged_at);

-- kept for one release in case anything needs recovering; a later migration drops them
ALTER TABLE tasks RENAME TO tasks_legacy;
ALTER TABLE task_templates RENAME TO task_templates_legacy;
