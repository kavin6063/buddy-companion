"""Migration runner: the same files, numbering and semantics the TypeScript
runner used (schema_version holds one row per applied version). From the
Python migration (wave 1) on, this is the only migrator; the webview only
checks the version through /health."""

from __future__ import annotations

import re
import time
from pathlib import Path

from buddy.infrastructure.db.connection import Database

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
# Pre-upgrade copies kept in the backups folder (the oldest go first).
KEEP_BACKUPS = 5


def migration_files() -> list[Path]:
    return sorted(MIGRATIONS_DIR.glob("*.sql"))


def split_statements(sql: str) -> list[str]:
    """The naive `;` + newline splitter the migration files were written for."""
    return [s.strip() for s in re.split(r";\s*(?:\n|$)", sql) if s.strip()]


def schema_version(db: Database) -> int:
    db.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)")
    rows = db.select("SELECT MAX(version) AS version FROM schema_version")
    v = rows[0]["version"] if rows else None
    return int(v) if v is not None else 0


def _backup(db: Database, backup_dir: Path, version: int) -> None:
    """Copies the database as it is before an upgrade, then keeps only the newest KEEP_BACKUPS copies."""
    stamp = time.strftime("%Y%m%dT%H%M%S")
    db.backup_to(backup_dir / f"buddy-schema{version}-{stamp}.db")
    copies = sorted(backup_dir.glob("buddy-schema*-*.db"), key=lambda p: p.stem.rsplit("-", 1)[-1])
    for old in copies[:-KEEP_BACKUPS]:
        old.unlink(missing_ok=True)


def migrate(db: Database, up_to: int | None = None, backup_dir: Path | None = None) -> int:
    """Applies pending migrations; returns the version afterwards. `up_to` stops early (tests seed old schemas).

    With `backup_dir`, a database that already has a schema is copied there before any migration changes it, so
    installing a new version never risks the only copy of the user's data. A brand-new database needs no copy."""
    files = migration_files()
    limit = len(files) if up_to is None else min(up_to, len(files))
    current = schema_version(db)
    if backup_dir is not None and 0 < current < limit:
        _backup(db, backup_dir, current)
    for v in range(current, limit):
        with db.tx():
            for stmt in split_statements(files[v].read_text(encoding="utf-8")):
                db.execute(stmt)
            db.execute("INSERT INTO schema_version (version) VALUES ($1)", [v + 1])
    return max(current, limit)
