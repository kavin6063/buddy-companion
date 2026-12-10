"""The user-settings table (key → string). Missing keys read as their default from domain/config."""

from __future__ import annotations

from buddy.domain.config import DEFAULTS
from buddy.infrastructure.db.connection import Database


class ConfigRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def get(self, key: str) -> str:
        rows = self._db.select("SELECT value FROM config WHERE key = $1", [key])
        return str(rows[0]["value"]) if rows else DEFAULTS.get(key, "")

    def set(self, key: str, value: str) -> None:
        self._db.execute(
            "INSERT INTO config (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        )

    def all(self) -> dict[str, str]:
        """Every known key with its stored value or default (stored keys that are no longer settings are left out)."""
        out = dict(DEFAULTS)
        for r in self._db.select("SELECT key, value FROM config"):
            if r["key"] in out:
                out[r["key"]] = str(r["value"])
        return out
