-- Developer tab: how long the user used the Mac with Buddy running, per logical day (never what was used, only how long).
CREATE TABLE IF NOT EXISTS activity_days (
  day           TEXT PRIMARY KEY,
  active_s      INTEGER NOT NULL DEFAULT 0 CHECK (active_s >= 0),
  coding_s      INTEGER NOT NULL DEFAULT 0 CHECK (coding_s >= 0),
  first_seen_at INTEGER,
  last_seen_at  INTEGER
);
