"""User-uploaded avatars: a sprite sheet in Buddy's layout, stored as a PNG data URL."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from buddy.infrastructure.db.connection import Database


@dataclass(frozen=True)
class Avatar:
    id: int
    name: str
    score: int | None
    created_at: str

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


class AvatarsRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def list_rows(self) -> list[Avatar]:
        """Without the sprites: they are large and fetched one at a time."""
        return [Avatar(**r) for r in self._db.select("SELECT id, name, score, created_at FROM avatars ORDER BY id")]

    def sprite(self, avatar_id: int) -> str | None:
        rows = self._db.select("SELECT sprite FROM avatars WHERE id = $1", [avatar_id])
        return str(rows[0]["sprite"]) if rows else None

    def create(self, name: str, sprite: str, score: int) -> int:
        return self._db.execute("INSERT INTO avatars (name, sprite, score) VALUES ($1, $2, $3)", [name.strip() or "My avatar", sprite, score]).last_insert_id

    def delete(self, avatar_id: int) -> bool:
        return self._db.execute("DELETE FROM avatars WHERE id = $1", [avatar_id]).rows_affected > 0
