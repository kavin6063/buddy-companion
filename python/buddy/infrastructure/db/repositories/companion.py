"""The companion logs: nudge decisions, DND history, briefings shown, and the
briefing's counts over the action tables. Ported from db/models/{nudges,dndLog,briefing}.ts."""

from __future__ import annotations

from dataclasses import dataclass

from buddy.infrastructure.db.connection import Database


@dataclass(frozen=True)
class ShownCount:
    kind: str
    priority: int
    n: int


class NudgeLogRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def log(self, nudge_id: str, kind: str, priority: int, outcome: str, at_ms: float) -> None:
        """Appends one gatekeeper decision. Only ids, kinds and outcomes are stored, never the text."""
        self._db.execute(
            "INSERT INTO nudge_log (nudge_id, kind, priority, at, outcome) VALUES ($1, $2, $3, $4, $5)",
            [nudge_id, kind, priority, int(at_ms), outcome],
        )

    def shown_since(self, since_ms: float) -> list[ShownCount]:
        """Shown nudges since a moment, grouped by kind and priority (rebuilds the daily caps on boot)."""
        rows = self._db.select(
            "SELECT kind, priority, COUNT(*) AS n FROM nudge_log WHERE outcome = 'shown' AND at >= $1 GROUP BY kind, priority",
            [int(since_ms)],
        )
        return [ShownCount(r["kind"], int(r["priority"]), int(r["n"])) for r in rows if int(r["priority"]) in (0, 1, 2, 3)]

    def purge_before(self, before_ms: float) -> None:
        """Retention: drops nudge, DND and mood-prompt log rows (mood entries themselves are kept)."""
        self._db.execute("DELETE FROM nudge_log WHERE at < $1", [int(before_ms)])
        self._db.execute("DELETE FROM dnd_log WHERE started_at < $1", [int(before_ms)])
        self._db.execute("DELETE FROM mood_prompts WHERE shown_at < $1", [int(before_ms)])


class DndLogRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def start(self, started_at_ms: float, mode: str, source: str) -> int:
        r = self._db.execute("INSERT INTO dnd_log (started_at, mode, source) VALUES ($1, $2, $3)", [int(started_at_ms), mode, source])
        return r.last_insert_id

    def end(self, ended_at_ms: float, ended_by: str) -> None:
        """Closes every open DND row (there is at most one in practice)."""
        self._db.execute("UPDATE dnd_log SET ended_at = $1, ended_by = $2 WHERE ended_at IS NULL", [int(ended_at_ms), ended_by])


# Open occurrences of non-interval actions (repeating "every N minutes" reminders are not "today's tasks").
_OPEN = """FROM occurrences o JOIN actions a ON a.id = o.action_id LEFT JOIN schedules s ON s.action_id = a.id
  WHERE a.status = 'active' AND (s.kind IS NULL OR s.kind != 'interval')
  AND o.state IN ('pending', 'firing', 'ringing', 'snoozed', 'dismissed')"""


class BriefingRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def shown(self, day: str) -> bool:
        return bool(self._db.select("SELECT day FROM briefing_log WHERE day = $1", [day]))

    def mark_shown(self, day: str, at_ms: float) -> None:
        """A second call for the same day is a no-op."""
        self._db.execute("INSERT OR IGNORE INTO briefing_log (day, shown_at) VALUES ($1, $2)", [day, int(at_ms)])

    def count_due_between(self, start_iso: str, end_iso: str) -> int:
        rows = self._db.select(f"SELECT COUNT(*) AS n {_OPEN} AND a.type = 'task' AND o.scheduled_for >= $1 AND o.scheduled_for < $2", [start_iso, end_iso])
        return int(rows[0]["n"] or 0)

    def count_due_before(self, start_iso: str) -> int:
        rows = self._db.select(f"SELECT COUNT(*) AS n {_OPEN} AND a.type = 'task' AND o.scheduled_for < $1", [start_iso])
        return int(rows[0]["n"] or 0)

    def pending_reminders_between(self, start_iso: str, end_iso: str) -> list[str]:
        """Fire times of reminders and alarms still to come today, earliest first (tasks are counted above)."""
        rows = self._db.select(
            f"SELECT o.fire_at {_OPEN} AND a.type != 'task' AND o.state IN ('pending', 'snoozed') AND o.fire_at >= $1 AND o.fire_at < $2 ORDER BY o.fire_at",
            [start_iso, end_iso],
        )
        return [r["fire_at"] for r in rows]
