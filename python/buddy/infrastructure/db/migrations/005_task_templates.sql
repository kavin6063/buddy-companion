CREATE TABLE IF NOT EXISTS task_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '📝',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 2,
  tags TEXT NOT NULL DEFAULT '',
  recurring TEXT,
  when_preset TEXT,
  remind_offset_min INTEGER,
  alert_style TEXT,
  quiet_start TEXT,
  quiet_end TEXT,
  water_interval_min INTEGER,
  water_snooze_min INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO task_templates (name, emoji, title, tags, recurring, when_preset, remind_offset_min, alert_style, quiet_start, quiet_end, water_interval_min, water_snooze_min, sort) VALUES
  ('Drink water', '💧', 'Drink water', 'health', NULL, NULL, NULL, 'swing', '22:00', '08:00', 30, 10, 0),
  ('Stretch break', '🧘', 'Stretch break', 'health', NULL, 'in1h', 0, 'walk', NULL, NULL, NULL, NULL, 1),
  ('Take meds', '💊', 'Take meds', 'health', 'FREQ=DAILY', 'tomorrow9', 0, 'swing', NULL, NULL, NULL, NULL, 2),
  ('Weekly review', '📋', 'Weekly review', 'work', 'FREQ=WEEKLY', 'nextMon9', 60, 'bubble', NULL, NULL, NULL, NULL, 3);
