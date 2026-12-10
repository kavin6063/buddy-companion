"""Chat history (chat_messages) and long-term memories (facts, summaries, journal)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Literal

from buddy.infrastructure.db.connection import Database

Role = Literal["user", "assistant", "system", "tool"]
MemoryKind = Literal["fact", "summary", "journal"]


@dataclass(frozen=True)
class ChatMessage:
    id: int
    role: Role
    content: str
    summarized: int
    created_at: str


@dataclass(frozen=True)
class Memory:
    id: int
    kind: MemoryKind
    content: str
    embedding: str | None
    created_at: str

    def vector(self) -> list[float]:
        """The stored embedding (JSON column). Non-arrays read as empty, which scores 0."""
        if not self.embedding:
            return []
        try:
            v = json.loads(self.embedding)
        except ValueError:
            return []
        return [float(x) for x in v] if isinstance(v, list) else []


class ChatLogRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def add_message(self, role: Role, content: str) -> int:
        return self._db.execute("INSERT INTO chat_messages (role, content) VALUES ($1, $2)", [role, content]).last_insert_id

    def recent_messages(self, n: int) -> list[ChatMessage]:
        rows = self._db.select("SELECT * FROM chat_messages ORDER BY id DESC LIMIT $1", [n])
        return [ChatMessage(**r) for r in reversed(rows)]

    def unsummarized_beyond(self, keep: int) -> list[ChatMessage]:
        rows = self._db.select(
            """SELECT * FROM chat_messages WHERE summarized = 0
            AND id <= COALESCE((SELECT id FROM chat_messages ORDER BY id DESC LIMIT 1 OFFSET $1), -1) ORDER BY id""",
            [keep],
        )
        return [ChatMessage(**r) for r in rows]

    def mark_summarized(self, ids: list[int]) -> None:
        if not ids:
            return
        placeholders = ",".join(f"${i + 1}" for i in range(len(ids)))
        self._db.execute(f"UPDATE chat_messages SET summarized = 1 WHERE id IN ({placeholders})", list(ids))

    def add_memory(self, kind: MemoryKind, content: str, embedding: list[float] | None) -> None:
        self._db.execute(
            "INSERT INTO memories (kind, content, embedding) VALUES ($1, $2, $3)",
            [kind, content, json.dumps(embedding) if embedding else None],
        )

    def list_memories(self, kind: MemoryKind | None = None, limit: int = 500) -> list[Memory]:
        rows = (
            self._db.select("SELECT * FROM memories WHERE kind = $1 ORDER BY id DESC LIMIT $2", [kind, limit])
            if kind
            else self._db.select("SELECT * FROM memories ORDER BY id DESC LIMIT $1", [limit])
        )
        return [Memory(**r) for r in rows]

    def clear_chat(self) -> None:
        """Forgets the conversation (the saved memories stay)."""
        self._db.execute("DELETE FROM chat_messages")

    def delete_memory(self, memory_id: int) -> bool:
        return self._db.execute("DELETE FROM memories WHERE id = $1", [memory_id]).rows_affected > 0
