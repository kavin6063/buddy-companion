-- what the buddy holds in an action-reminder scene: an emoji, or "obj:<name>" for a built-in pixel prop
ALTER TABLE tasks ADD COLUMN emoji TEXT;

UPDATE tasks SET emoji = 'obj:bottle' WHERE kind = 'water';
-- template emoji doubles as the held object; water templates keep the pixel bottle
UPDATE task_templates SET emoji = 'obj:bottle' WHERE emoji = '💧' AND water_interval_min > 0;
