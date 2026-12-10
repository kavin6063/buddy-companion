-- Tier 2: mood check-ins, the single weather cache row, and audio device corrections.
CREATE TABLE IF NOT EXISTS mood_logs (
  day        TEXT PRIMARY KEY,
  score      INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  note       TEXT,
  logged_at  INTEGER NOT NULL,
  source     TEXT NOT NULL DEFAULT 'prompt',
  edited_at  INTEGER
);

CREATE TABLE IF NOT EXISTS mood_prompts (
  day      TEXT PRIMARY KEY,
  shown_at INTEGER NOT NULL,
  outcome  TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS weather_cache (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  fetched_at INTEGER NOT NULL,
  payload    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_device_overrides (
  device_name TEXT PRIMARY KEY,
  treat_as    TEXT NOT NULL CHECK (treat_as IN ('headphones', 'speakers'))
);
