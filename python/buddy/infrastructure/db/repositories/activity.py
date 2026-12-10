"""Seconds of use per logical day: one row a day, only ever added to."""

from __future__ import annotations

from buddy.domain.activity.stats import ActivityDay
from buddy.infrastructure.db.connection import Database


class ActivityRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def add(self, day: str, active_s: int, coding_s: int, at_ms: float) -> None:
        """Adds to the day's totals (creating the row on the first sample). `first_seen_at` keeps the first sample's time."""
        self._db.execute(
            """INSERT INTO activity_days (day, active_s, coding_s, first_seen_at, last_seen_at) VALUES ($1, $2, $3, $4, $4)
            ON CONFLICT(day) DO UPDATE SET active_s = active_s + excluded.active_s, coding_s = coding_s + excluded.coding_s,
            last_seen_at = excluded.last_seen_at""",
            [day, active_s, coding_s, int(at_ms)],
        )

    def list_from(self, from_day: str) -> list[ActivityDay]:
        """Days from `from_day` (inclusive), oldest first."""
        rows = self._db.select("SELECT * FROM activity_days WHERE day >= $1 ORDER BY day", [from_day])
        return [ActivityDay(r["day"], int(r["active_s"]), int(r["coding_s"]), r["first_seen_at"], r["last_seen_at"]) for r in rows]

    def tracking_since(self) -> str | None:
        rows = self._db.select("SELECT MIN(day) AS d FROM activity_days")
        return rows[0]["d"] if rows and rows[0]["d"] else None

    def wipe(self) -> None:
        self._db.execute("DELETE FROM activity_days")
