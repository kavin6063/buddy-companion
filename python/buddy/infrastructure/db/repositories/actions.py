from __future__ import annotations

from datetime import datetime
from typing import Any

from buddy.clock import to_iso
from buddy.domain.actions.entities import Action, ActionStatus
from buddy.infrastructure.db.connection import Database


def _to_action(r: dict[str, Any]) -> Action:
    return Action(
        id=int(r["id"]),
        type=r["type"],
        title=r["title"],
        notes=r["notes"],
        tags=r["tags"],
        priority=int(r["priority"]),
        emoji=r["emoji"],
        alert_style=r["alert_style"],
        status=r["status"],
        created_at=r["created_at"],
        completed_at=r["completed_at"],
        updated_at=r["updated_at"],
    )


class SqliteActionsRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def get(self, action_id: int) -> Action | None:
        rows = self._db.select("SELECT * FROM actions WHERE id = $1", [action_id])
        return _to_action(rows[0]) if rows else None

    def list_rows(self, status: str = "open", search: str | None = None) -> list[Action]:
        where: list[str] = []
        params: list[Any] = []
        if status == "open":
            where.append("status != 'done'")
        elif status == "done":
            where.append("status = 'done'")
        if search:
            params.append(f"%{search}%")
            where.append(f"(title LIKE ${len(params)} OR notes LIKE ${len(params)})")
        sql = f"SELECT * FROM actions {'WHERE ' + ' AND '.join(where) if where else ''}"
        return [_to_action(r) for r in self._db.select(sql, params)]

    def find_by_title(self, title: str) -> Action | None:
        rows = self._db.select("SELECT * FROM actions WHERE status != 'done' AND title LIKE $1 ORDER BY id DESC LIMIT 1", [f"%{title}%"])
        return _to_action(rows[0]) if rows else None

    def insert(self, fields: dict[str, Any], status: ActionStatus, created_at: str) -> int:
        row = {**fields, "status": status, "created_at": created_at}
        cols = list(row.keys())
        placeholders = ", ".join(f"${i + 1}" for i in range(len(cols)))
        return self._db.execute(f"INSERT INTO actions ({', '.join(cols)}) VALUES ({placeholders})", list(row.values())).last_insert_id

    def update_fields(self, action_id: int, fields: dict[str, Any], updated_at: str) -> None:
        cols = list(fields.keys())
        sets = ", ".join(f"{c} = ${i + 1}" for i, c in enumerate(cols))
        self._db.execute(
            f"UPDATE actions SET {sets}, updated_at = ${len(cols) + 1} WHERE id = ${len(cols) + 2}",
            [*fields.values(), updated_at, action_id],
        )

    def set_status(self, action_id: int, status: ActionStatus, now_iso: str) -> None:
        self._db.execute(
            "UPDATE actions SET status = $1, completed_at = $2, updated_at = $3 WHERE id = $4",
            [status, now_iso if status == "done" else None, now_iso, action_id],
        )

    def delete(self, action_id: int) -> None:
        self._db.execute("DELETE FROM actions WHERE id = $1", [action_id])

    def all_tags(self) -> list[str]:
        """Every tag used on any action, most used first."""
        count: dict[str, int] = {}
        for r in self._db.select("SELECT tags FROM actions WHERE tags != ''"):
            for t in (x.strip() for x in r["tags"].split(",")):
                if t:
                    count[t] = count.get(t, 0) + 1
        return [t for t, _ in sorted(count.items(), key=lambda kv: -kv[1])]


class SqliteDeliveriesRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def record(self, occurrence_id: int, channel: str, nudge_id: str, now: datetime) -> bool:
        """False when that exact delivery already exists — "announce once" across restarts and racing writers."""
        r = self._db.execute(
            "INSERT OR IGNORE INTO deliveries (occurrence_id, channel, nudge_id, at) VALUES ($1, $2, $3, $4)",
            [occurrence_id, channel, nudge_id, to_iso(now)],
        )
        return r.rows_affected == 1

    def set_outcome(self, occurrence_id: int, outcome: str) -> None:
        self._db.execute(
            "UPDATE deliveries SET outcome = $1 WHERE occurrence_id = $2 AND channel IN ('scene', 'bubble') AND outcome IS NULL",
            [outcome, occurrence_id],
        )


class SqliteWaterRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def log(self, action_id: int, now: datetime) -> None:
        self._db.execute("INSERT INTO water_logs (action_id, logged_at) VALUES ($1, $2)", [action_id, to_iso(now)])

    def count_since(self, from_iso: str) -> int:
        rows = self._db.select("SELECT COUNT(*) AS n FROM water_logs WHERE logged_at >= $1", [from_iso])
        return int(rows[0]["n"] or 0)
