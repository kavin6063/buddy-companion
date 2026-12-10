"""Chat drafts waiting for answers or approval. The status transition is atomic, so a
double click (or two windows) can never create a task twice — same rule as the TS model."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from buddy.clock import to_iso
from buddy.infrastructure.db.connection import Database

DraftStatus = Literal["asking", "preview", "approved", "cancelled", "undone", "expired"]
DraftKind = Literal["create", "delete"]

# Drafts nobody answered within this window are dropped.
ACTION_TTL = timedelta(minutes=30)


@dataclass(frozen=True)
class PendingAction:
    id: int
    kind: DraftKind
    payload: dict[str, Any]
    status: DraftStatus
    task_id: int | None
    created_at: str
    updated_at: str


def _row(r: dict[str, Any]) -> PendingAction:
    payload: Any = json.loads(r["payload"])
    return PendingAction(
        id=int(r["id"]),
        kind=r["kind"],
        payload=payload if isinstance(payload, dict) else {},
        status=r["status"],
        task_id=r["task_id"],
        created_at=r["created_at"],
        updated_at=r["updated_at"],
    )


class PendingActionsRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def create(self, kind: DraftKind, payload: dict[str, Any], status: DraftStatus, now: datetime) -> PendingAction:
        r = self._db.execute(
            "INSERT INTO pending_actions (kind, payload, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)",
            [kind, json.dumps(payload, ensure_ascii=False), status, to_iso(now)],
        )
        got = self.get(r.last_insert_id)
        if got is None:
            raise RuntimeError(f"pending action {r.last_insert_id} not found after insert")
        return got

    def get(self, action_id: int) -> PendingAction | None:
        rows = self._db.select("SELECT * FROM pending_actions WHERE id = $1", [action_id])
        return _row(rows[0]) if rows else None

    def active(self, now: datetime) -> PendingAction | None:
        """The newest draft still waiting on the user, expiring stale ones first."""
        self._db.execute(
            "UPDATE pending_actions SET status = 'expired' WHERE status IN ('asking', 'preview') AND updated_at < $1",
            [to_iso(now - ACTION_TTL)],
        )
        rows = self._db.select("SELECT * FROM pending_actions WHERE status IN ('asking', 'preview') ORDER BY id DESC LIMIT 1")
        return _row(rows[0]) if rows else None

    def save(
        self, action_id: int, now: datetime, *, payload: dict[str, Any] | None = None, status: DraftStatus | None = None, task_id: int | Literal["keep"] | None = "keep"
    ) -> None:
        sets = ["updated_at = $1"]
        params: list[Any] = [to_iso(now)]

        def add(col: str, v: Any) -> None:
            params.append(v)
            sets.append(f"{col} = ${len(params)}")

        if payload is not None:
            add("payload", json.dumps(payload, ensure_ascii=False))
        if status is not None:
            add("status", status)
        if task_id != "keep":
            add("task_id", task_id)
        params.append(action_id)
        self._db.execute(f"UPDATE pending_actions SET {', '.join(sets)} WHERE id = ${len(params)}", params)

    def transition(self, action_id: int, from_: list[DraftStatus], to: DraftStatus, now: datetime) -> bool:
        """Atomically moves a draft between states; False when another click got there first."""
        placeholders = ", ".join(f"${i + 4}" for i in range(len(from_)))
        r = self._db.execute(
            f"UPDATE pending_actions SET status = $1, updated_at = $2 WHERE id = $3 AND status IN ({placeholders})",
            [to, to_iso(now), action_id, *from_],
        )
        return r.rows_affected > 0

    def cancel_open(self, now: datetime, except_id: int | None = None) -> None:
        self._db.execute(
            "UPDATE pending_actions SET status = 'cancelled', updated_at = $1 WHERE status IN ('asking', 'preview') AND id != $2",
            [to_iso(now), except_id if except_id is not None else -1],
        )
