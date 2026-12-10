from __future__ import annotations

from datetime import datetime
from typing import Any

from buddy.clock import parse_iso, to_iso
from buddy.domain.actions.entities import ActionType, Occurrence, OccurrenceState
from buddy.domain.actions.lifecycle import OPEN_STATES, Transition
from buddy.infrastructure.db.connection import Database

_OPEN_SQL = ", ".join(f"'{s}'" for s in OPEN_STATES)


def _to_occ(r: dict[str, Any]) -> Occurrence:
    return Occurrence(
        id=int(r["id"]),
        action_id=int(r["action_id"]),
        scheduled_for=r["scheduled_for"],
        fire_at=r["fire_at"],
        state=r["state"],
        rings=int(r["rings"]),
        fired_at=r["fired_at"],
        resolved_at=r["resolved_at"],
    )


def _open_where(type_: ActionType) -> str:
    """A dismissed task still needs doing, so it stays its action's open occurrence."""
    return f"state IN ({_OPEN_SQL}, 'dismissed')" if type_ == "task" else f"state IN ({_OPEN_SQL})"


class SqliteOccurrencesRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def get(self, occ_id: int) -> Occurrence | None:
        rows = self._db.select("SELECT * FROM occurrences WHERE id = $1", [occ_id])
        return _to_occ(rows[0]) if rows else None

    def open_for(self, action_id: int, type_: ActionType) -> Occurrence | None:
        rows = self._db.select(f"SELECT * FROM occurrences WHERE action_id = $1 AND {_open_where(type_)} ORDER BY scheduled_for DESC LIMIT 1", [action_id])
        return _to_occ(rows[0]) if rows else None

    def last_for(self, action_id: int) -> Occurrence | None:
        rows = self._db.select("SELECT * FROM occurrences WHERE action_id = $1 ORDER BY scheduled_for DESC, id DESC LIMIT 1", [action_id])
        return _to_occ(rows[0]) if rows else None

    def all_open(self) -> list[Occurrence]:
        rows = self._db.select(
            f"""SELECT o.* FROM occurrences o JOIN actions a ON a.id = o.action_id
            WHERE o.state IN ({_OPEN_SQL}) OR (a.type = 'task' AND o.state = 'dismissed') ORDER BY o.scheduled_for"""
        )
        return [_to_occ(r) for r in rows]

    def insert(self, action_id: int, scheduled_for: str, fire_at: str | None, state: OccurrenceState = "pending", resolved_at: str | None = None) -> bool:
        """Creates an occurrence unless that due moment already exists. True when this call created it."""
        r = self._db.execute(
            "INSERT OR IGNORE INTO occurrences (action_id, scheduled_for, fire_at, state, resolved_at) VALUES ($1, $2, $3, $4, $5)",
            [action_id, scheduled_for, fire_at, state, resolved_at],
        )
        return r.rows_affected == 1

    def due(self, now: datetime) -> list[Occurrence]:
        """Occurrences whose alert time has come: waiting, snoozed, or an alarm due to ring again."""
        rows = self._db.select(
            "SELECT * FROM occurrences WHERE state IN ('pending', 'snoozed', 'ringing') AND fire_at IS NOT NULL AND fire_at <= $1 ORDER BY fire_at",
            [to_iso(now)],
        )
        return [_to_occ(r) for r in rows]

    def next_fire_at(self, after: datetime) -> datetime | None:
        """When the next alert is due, strictly after `after` (what the scheduler sleeps until)."""
        rows = self._db.select(
            "SELECT MIN(fire_at) AS t FROM occurrences WHERE state IN ('pending', 'snoozed', 'ringing') AND fire_at IS NOT NULL AND fire_at > $1",
            [to_iso(after)],
        )
        t = rows[0]["t"] if rows else None
        return parse_iso(t) if t else None

    def stale_firing(self, before: datetime) -> list[Occurrence]:
        """Alerts shown before `before` that nobody ever answered."""
        rows = self._db.select("SELECT * FROM occurrences WHERE state = 'firing' AND fired_at IS NOT NULL AND fired_at < $1", [to_iso(before)])
        return [_to_occ(r) for r in rows]

    def apply_transition(self, occ: Occurrence, t: Transition, now: datetime) -> bool:
        """Compare-and-swap on (state, rings): of two writers racing for the same alert, exactly one wins."""
        sets = ["state = $1"]
        params: list[Any] = [t.state]

        def add(col: str, v: Any) -> None:
            params.append(v)
            sets.append(f"{col} = ${len(params)}")

        if t.set_fire_at:
            add("fire_at", t.fire_at)
        if t.rings is not None:
            add("rings", t.rings)
        if t.fired:
            add("fired_at", to_iso(now))
        if t.resolved:
            add("resolved_at", to_iso(now))
        params.extend([occ.id, occ.state, occ.rings])
        n = len(params)
        r = self._db.execute(f"UPDATE occurrences SET {', '.join(sets)} WHERE id = ${n - 2} AND state = ${n - 1} AND rings = ${n}", params)
        return r.rows_affected == 1

    def close_missed(self, occ_id: int, now: datetime) -> None:
        self._db.execute(
            "UPDATE occurrences SET state = 'missed', fire_at = NULL, resolved_at = $1 WHERE id = $2 AND state NOT IN ('done', 'skipped', 'missed')",
            [to_iso(now), occ_id],
        )

    def cancel_open(self, action_id: int) -> None:
        """The schedule changed or the action was paused: nothing already planned may still fire. History stays."""
        open_ = "action_id = $1 AND state IN ('pending', 'snoozed', 'firing', 'ringing', 'dismissed')"
        self._db.execute(f"DELETE FROM deliveries WHERE occurrence_id IN (SELECT id FROM occurrences WHERE {open_})", [action_id])
        self._db.execute(f"DELETE FROM occurrences WHERE {open_}", [action_id])

    def delete_for(self, action_id: int) -> None:
        self._db.execute("DELETE FROM deliveries WHERE occurrence_id IN (SELECT id FROM occurrences WHERE action_id = $1)", [action_id])
        self._db.execute("DELETE FROM occurrences WHERE action_id = $1", [action_id])

    def completions_since(self, from_iso: str) -> list[str]:
        """Completion times of tasks, reminders and alarms (interval check-ins aren't "work done")."""
        rows = self._db.select(
            """SELECT o.resolved_at FROM occurrences o LEFT JOIN schedules s ON s.action_id = o.action_id
            WHERE o.state = 'done' AND o.resolved_at >= $1 AND (s.kind IS NULL OR s.kind != 'interval')""",
            [from_iso],
        )
        return [r["resolved_at"] for r in rows]

    def done_count_since(self, from_iso: str) -> int:
        return len(self.completions_since(from_iso))

    def latest_done(self, action_id: int) -> Occurrence | None:
        rows = self._db.select("SELECT * FROM occurrences WHERE action_id = $1 AND state = 'done' ORDER BY resolved_at DESC LIMIT 1", [action_id])
        return _to_occ(rows[0]) if rows else None

    def reopen(self, occ_id: int) -> None:
        self._db.execute("UPDATE occurrences SET state = 'dismissed', resolved_at = NULL WHERE id = $1", [occ_id])

    def delete_one(self, occ_id: int) -> None:
        self._db.execute("DELETE FROM occurrences WHERE id = $1", [occ_id])
