"""The migration runner: same semantics as the old TypeScript one, plus the 010
legacy mapping (ported from tests/backend/db/migration010.test.ts)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from buddy.apps.actions.service import ActionsService
from buddy.clock import FrozenClock, local, to_iso
from buddy.domain.actions.entities import IntervalSchedule, OnceSchedule, RepeatSchedule
from buddy.events import EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.migrations import KEEP_BACKUPS, migrate, migration_files, schema_version, split_statements


def iso(d: int, h: int, m: int = 0) -> str:
    return to_iso(local(2026, 10, d, h, m))


def test_files_are_complete_and_ordered() -> None:
    names = [f.name for f in migration_files()]
    assert names[0] == "001_init.sql" and names[9] == "010_actions.sql" and names == sorted(names)


def test_split_statements_matches_the_old_splitter() -> None:
    assert split_statements("CREATE TABLE a (x);\nINSERT INTO a VALUES (1);\n") == ["CREATE TABLE a (x)", "INSERT INTO a VALUES (1)"]
    assert split_statements("SELECT 'a;b'") == ["SELECT 'a;b'"]


def test_migrate_is_idempotent_and_versioned() -> None:
    db = Database(":memory:")
    assert migrate(db, up_to=3) == 3
    assert schema_version(db) == 3
    assert migrate(db) == len(migration_files())
    assert migrate(db) == len(migration_files())
    db.close()


def test_010_moves_every_kind_of_task_with_id_schedule_and_occurrence() -> None:
    db = Database(":memory:")
    migrate(db, up_to=9)

    def ins(cols: dict[str, object]) -> None:
        keys = list(cols.keys())
        ph = ", ".join(f"${i + 1}" for i in range(len(keys)))
        db.execute(f"INSERT INTO tasks ({', '.join(keys)}) VALUES ({ph})", list(cols.values()))

    ins({"id": 1, "title": "Report", "description": "Q3", "due_date": iso(28, 9), "remind_at": iso(28, 8, 50), "priority": 3, "tags": "work"})
    ins({"id": 2, "title": "Standup", "due_date": iso(26, 9), "remind_at": iso(26, 9), "recurring": "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"})
    water_row = {"id": 3, "title": "Drink water", "kind": "water", "water_interval_min": 30, "water_snooze_min": 5, "remind_at": iso(27, 11)}
    ins({**water_row, "quiet_start": "22:00", "quiet_end": "08:00", "emoji": "obj:bottle", "alert_style": "swing"})
    ins({"id": 4, "title": "Wake up", "kind": "alarm", "due_date": iso(28, 7), "remind_at": iso(28, 7), "alert_style": "swing"})
    ins({"id": 5, "title": "Old", "status": "done", "completed_at": iso(26, 12)})
    ins({"id": 6, "title": "Paused water", "kind": "water", "water_interval_min": 60, "remind_at": None})
    ins({"id": 7, "title": "Milk"})
    db.execute("INSERT INTO water_logs (task_id, logged_at) VALUES (3, $1)", [iso(27, 10)])

    migrate(db)
    svc = ActionsService(db, EventBus(), FrozenClock(local(2026, 10, 27, 9)))

    report = svc.get(1)
    assert report is not None and (report.type, report.notes, report.priority, report.tags) == ("task", "Q3", 3, "work")
    assert isinstance(report.schedule, OnceSchedule) and report.schedule.at == iso(28, 9) and report.schedule.lead_min == 10
    assert report.next is not None and (report.next.state, report.next.fire_at) == ("pending", iso(28, 8, 50))

    standup = svc.get(2)
    assert standup is not None and isinstance(standup.schedule, RepeatSchedule)
    assert (standup.schedule.freq, standup.schedule.local_time) == ("weekly", "09:00")

    water = svc.get(3)
    assert water is not None and (water.type, water.emoji) == ("reminder", "obj:bottle")
    assert isinstance(water.schedule, IntervalSchedule)
    assert (water.schedule.every_min, water.schedule.snooze_min, water.schedule.active_start, water.schedule.active_end) == (30, 5, "08:00", "22:00")
    assert water.next is not None and water.next.fire_at == iso(27, 11)

    alarm = svc.get(4)
    assert alarm is not None and alarm.type == "alarm" and isinstance(alarm.schedule, OnceSchedule)

    done = svc.get(5)
    assert done is not None and done.status == "done" and done.schedule is None

    paused = svc.get(6)
    assert paused is not None and paused.status == "paused" and paused.next is None

    milk = svc.get(7)
    assert milk is not None and milk.type == "task" and milk.schedule is None and milk.next is None

    assert svc.occurrences.completions_since(iso(26, 0)) == [iso(26, 12)]
    assert len(db.select("SELECT id FROM tasks_legacy")) == 7
    assert [r["action_id"] for r in db.select("SELECT action_id FROM water_logs")] == [3]
    db.close()


def test_012_moves_a_stored_llama_choice_to_qwen_and_keeps_other_choices() -> None:
    for stored, expected in (("llama3.2:3b", "qwen3:4b-instruct"), ("llama3.2:1b", "qwen3:4b-instruct"), ("mistral:7b", "mistral:7b")):
        db = Database(":memory:")
        migrate(db, up_to=11)
        db.execute("INSERT INTO config (key, value) VALUES ('chat_model', $1), ('grammar_model', $1)", [stored])
        migrate(db)
        rows = {r["key"]: r["value"] for r in db.select("SELECT key, value FROM config")}
        assert rows["chat_model"] == expected
        assert rows["grammar_model"] == ("" if stored.startswith("llama3.2") else stored)
        db.close()


# ---- a backup before the schema changes (an upgrade never risks the only copy) ----


def test_upgrading_a_database_with_data_backs_it_up_first(tmp_path: Path) -> None:
    db = Database(tmp_path / "buddy.db")
    migrate(db, up_to=3)
    db.execute("INSERT INTO config (key, value) VALUES ('user_name', 'Sam')")
    backups = tmp_path / "backups"
    migrate(db, backup_dir=backups)
    (b,) = backups.iterdir()
    assert b.name.startswith("buddy-schema3-") and b.suffix == ".db"
    old = sqlite3.connect(b)
    assert old.execute("SELECT value FROM config WHERE key = 'user_name'").fetchone() == ("Sam",)
    assert old.execute("SELECT MAX(version) FROM schema_version").fetchone() == (3,)
    old.close()
    db.close()


def test_a_new_or_current_database_needs_no_backup(tmp_path: Path) -> None:
    db = Database(tmp_path / "buddy.db")
    backups = tmp_path / "backups"
    migrate(db, backup_dir=backups)
    migrate(db, backup_dir=backups)
    assert not backups.exists()
    db.close()


def test_only_the_newest_backups_are_kept(tmp_path: Path) -> None:
    backups = tmp_path / "backups"
    backups.mkdir()
    for i in range(KEEP_BACKUPS + 2):
        (backups / f"buddy-schema1-2020010{i}T000000.db").write_bytes(b"")
    db = Database(tmp_path / "buddy.db")
    migrate(db, up_to=1)
    migrate(db, backup_dir=backups)
    names = sorted(p.name for p in backups.iterdir())
    assert len(names) == KEEP_BACKUPS and names[-1].startswith("buddy-schema1-2") and "20200100" not in "".join(names)
    db.close()


RETIRED_TABLES = ("books", "reading_sessions", "vocab_entries", "vocab_contexts", "reading_notes", "vocab_reviews", "integration_sync")


def _tables(db: Database) -> set[str]:
    return {r["name"] for r in db.select("SELECT name FROM sqlite_master WHERE type = 'table'")}


def test_013_reserved_and_014_retire_reading_create_nothing_on_a_fresh_database() -> None:
    db = Database(":memory:")
    assert migrate(db) == len(migration_files())
    assert not _tables(db) & set(RETIRED_TABLES)
    db.close()


def test_014_retire_reading_cleans_a_database_the_2_1_reading_migration_already_ran_on() -> None:
    db = Database(":memory:")
    # a 2.1/2.2 database: schema version 13, with what the shipped reading migration created and a user on the Snoopy suit
    assert migrate(db, up_to=13) == 13
    at = iso(24, 10)
    db.execute("CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL)")
    db.execute("CREATE TABLE reading_sessions (id INTEGER PRIMARY KEY, book_id INTEGER REFERENCES books(id) ON DELETE SET NULL)")
    db.execute("CREATE TABLE vocab_entries (id INTEGER PRIMARY KEY, book_id INTEGER REFERENCES books(id), session_id INTEGER REFERENCES reading_sessions(id))")
    db.execute("CREATE TABLE vocab_contexts (id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES vocab_entries(id) ON DELETE CASCADE)")
    db.execute("CREATE TABLE reading_notes (id INTEGER PRIMARY KEY, book_id INTEGER REFERENCES books(id), session_id INTEGER REFERENCES reading_sessions(id))")
    db.execute("CREATE TABLE vocab_reviews (id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES vocab_entries(id) ON DELETE CASCADE)")
    db.execute("CREATE TABLE integration_sync (id INTEGER PRIMARY KEY, local_key TEXT NOT NULL)")
    db.execute("INSERT INTO books (id, title) VALUES (1, 'Dune')")
    db.execute("INSERT INTO reading_sessions (id, book_id) VALUES (1, 1)")
    db.execute("INSERT INTO vocab_entries (id, book_id, session_id) VALUES (1, 1, 1)")
    db.execute("INSERT INTO vocab_contexts (entry_id) VALUES (1)")
    db.execute("INSERT INTO vocab_reviews (entry_id) VALUES (1)")
    db.execute("INSERT INTO reading_notes (book_id, session_id) VALUES (1, 1)")
    for key, value in (("reading_state", at), ("reading_pose", "yes"), ("suit", "snoopy"), ("buddy_name", "Pip")):
        db.execute("INSERT INTO config (key, value) VALUES ($1, $2)", [key, value])
    assert migrate(db) == 14
    assert not _tables(db) & set(RETIRED_TABLES)
    config = {r["key"]: r["value"] for r in db.select("SELECT key, value FROM config")}
    assert config == {"suit": "classic", "buddy_name": "Pip"}
    db.close()


def test_014_retire_reading_keeps_any_other_suit() -> None:
    db = Database(":memory:")
    migrate(db, up_to=13)
    db.execute("INSERT INTO config (key, value) VALUES ('suit', 'noir')")
    migrate(db)
    assert db.select("SELECT value FROM config WHERE key = 'suit'")[0]["value"] == "noir"
    db.close()
