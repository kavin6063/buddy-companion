ALTER TABLE tasks ADD COLUMN alert_style TEXT;
ALTER TABLE tasks ADD COLUMN quiet_start TEXT;
ALTER TABLE tasks ADD COLUMN quiet_end TEXT;

UPDATE tasks SET
  alert_style = COALESCE((SELECT value FROM config WHERE key = 'water_entrance'), 'swing'),
  quiet_start = COALESCE((SELECT value FROM config WHERE key = 'water_quiet_start'), '22:00'),
  quiet_end = COALESCE((SELECT value FROM config WHERE key = 'water_quiet_end'), '08:00')
WHERE water_interval_min > 0;

DELETE FROM config WHERE key IN ('water_entrance', 'water_quiet_start', 'water_quiet_end');
