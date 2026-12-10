"""CSV and Markdown reading and writing (ports the import/export cases of tests/backend/logic.test.ts)."""

from __future__ import annotations

from buddy.domain.sync.formats import action_from_csv_row, csv_escape, habit_from_csv_row, md_task_input, parse_csv, parse_markdown_tasks, to_csv


def test_round_trips_csv_with_quotes_and_commas() -> None:
    csv = to_csv([{"title": 'Say "hi", then go', "n": 1}], ["title", "n"])
    assert parse_csv(csv) == [{"title": 'Say "hi", then go', "n": "1"}]


def test_csv_cells_may_hold_line_breaks_and_windows_endings() -> None:
    assert parse_csv('a,b\r\n"one\ntwo",3\r\n\r\n') == [{"a": "one\ntwo", "b": "3"}]
    assert csv_escape(None) == "" and csv_escape("plain") == "plain"


def test_short_rows_fill_with_empty_cells() -> None:
    assert parse_csv("a,b,c\n1,2\n") == [{"a": "1", "b": "2", "c": ""}]


def test_parses_markdown_checklists() -> None:
    a, b = parse_markdown_tasks("- [x] Ship it !high #work\n- [ ] Call mom due:2026-10-25T10:00 every:FREQ=WEEKLY\nnot a task")
    assert (a.title, a.done, a.priority, a.tags) == ("Ship it", True, 3, "work")
    assert (b.title, b.done, b.recurring) == ("Call mom", False, "FREQ=WEEKLY") and b.due is not None


def test_a_markdown_task_with_a_due_time_becomes_a_scheduled_task() -> None:
    (t,) = parse_markdown_tasks("- [ ] Call mom due:2026-10-25T10:00 every:FREQ=WEEKLY")
    item = md_task_input(t)
    assert item.input.schedule is not None and item.input.schedule.kind == "repeat" and not item.done


def test_old_and_hand_edited_csv_rows_fall_back_to_defaults() -> None:
    old = action_from_csv_row({"title": "Drink water", "water_interval_min": "30", "description": "sip", "priority": "9", "alert_style": "dance"})
    assert (old.input.type, old.input.notes, old.input.priority, old.input.alert_style) == ("reminder", "sip", 2, None)
    assert old.input.schedule is not None and old.input.schedule.kind == "interval"
    assert action_from_csv_row({"title": "Wake", "kind": "alarm", "due": "not a date"}).input.type == "alarm"
    assert action_from_csv_row({"title": "x", "status": "done"}).done


def test_habit_rows() -> None:
    h = habit_from_csv_row({"name": "Read", "frequency": "weekly", "target": "3"})
    assert h is not None and (h.frequency, h.target) == ("weekly", 3)
    assert habit_from_csv_row({"name": "x", "frequency": "hourly", "target": "junk"}) == habit_from_csv_row({"name": "x"})
    assert habit_from_csv_row({"name": ""}) is None
