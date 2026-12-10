"""The one SQLite door. Repositories run their SQL through this and nothing else.

One connection, one re-entrant lock: every read and write is serialized, and a
service's transaction (`with db.tx():`) holds the lock across all its statements,
so nothing interleaves inside it. SQL keeps the backend's historical ``$1``
placeholder style (converted to ``?1`` here), so statements port verbatim from
the TypeScript models. WAL + busy_timeout keep us polite with the webview's
tauri-plugin-sql connection during the migration waves."""

from __future__ import annotations

import re
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_PARAM = re.compile(r"\$(\d+)")


@dataclass(frozen=True)
class ExecResult:
    last_insert_id: int
    rows_affected: int


class Database:
    def __init__(self, path: Path | str) -> None:
        file_db = str(path) != ":memory:"
        if file_db:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.isolation_level = None  # explicit BEGIN/COMMIT only
        self._lock = threading.RLock()
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.execute("PRAGMA busy_timeout = 5000")
        if file_db:
            self._conn.execute("PRAGMA journal_mode = WAL")

    def select(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        with self._lock:
            cur = self._conn.execute(_PARAM.sub(r"?\1", sql), params or [])
            return [dict(r) for r in cur.fetchall()]

    def execute(self, sql: str, params: list[Any] | None = None) -> ExecResult:
        with self._lock:
            cur = self._conn.execute(_PARAM.sub(r"?\1", sql), params or [])
            if not self._conn.in_transaction:
                self._conn.commit()
            return ExecResult(cur.lastrowid or 0, cur.rowcount if cur.rowcount >= 0 else 0)

    @contextmanager
    def tx(self) -> Iterator[None]:
        """A service-owned transaction; nested use joins the outer one."""
        with self._lock:
            if self._conn.in_transaction:
                yield
                return
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                yield
            except BaseException:
                self._conn.rollback()
                raise
            self._conn.commit()

    def backup_to(self, path: Path) -> None:
        """A consistent copy of the whole database (WAL included) through sqlite's online backup."""
        path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            dest = sqlite3.connect(str(path))
            try:
                self._conn.backup(dest)
            finally:
                dest.close()

    def close(self) -> None:
        with self._lock:
            self._conn.close()
