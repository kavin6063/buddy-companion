-- Tier 1: nudge gatekeeper log, Do Not Disturb history, and the once-a-day briefing marker.
CREATE TABLE IF NOT EXISTS briefing_log (
  day      TEXT PRIMARY KEY,
  shown_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nudge_log (
  id       INTEGER PRIMARY KEY,
  nudge_id TEXT NOT NULL,
  kind     TEXT NOT NULL,
  priority INTEGER NOT NULL,
  at       INTEGER NOT NULL,
  outcome  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nudge_log_at ON nudge_log(at);

CREATE TABLE IF NOT EXISTS dnd_log (
  id         INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER,
  mode       TEXT NOT NULL,
  source     TEXT NOT NULL,
  ended_by   TEXT
);
