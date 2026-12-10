"""The CSV/Markdown cases of tests/backend/sync_tier2.test.ts (the wipe case is DB-only)."""

from datetime import UTC, datetime

from buddy.domain.mood.export import MoodLog, moods_to_csv, moods_to_markdown


def ms(dt: datetime) -> int:
    return round(dt.timestamp() * 1000)


ROW = MoodLog(day="2026-10-27", score=2, note='tired, "long" day', logged_at=ms(datetime(2026, 10, 27, 12, tzinfo=UTC)), source="prompt")


def test_exports_mood_entries_with_notes_quoted() -> None:
    assert moods_to_csv([ROW]).split("\n")[1] == '2026-10-27,2,Low,"tired, ""long"" day",2026-10-27T12:00:00.000Z,prompt'
    assert "- 2026-10-27: Low (2/5) — tired" in moods_to_markdown([ROW])
    assert moods_to_csv([]) == "day,score,label,note,logged_at,source\n"


def test_an_entry_without_a_note_leaves_the_field_empty_and_drops_the_dash() -> None:
    row = MoodLog(day="2026-10-28", score=5, note=None, logged_at=0, source="tray")
    assert moods_to_csv([row]).split("\n")[1] == "2026-10-28,5,Great,,1970-01-01T00:00:00.000Z,tray"
    assert moods_to_markdown([row]) == "# Mood\n\n- 2026-10-28: Great (5/5)\n"
