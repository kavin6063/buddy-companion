"""Pins the pure draft edits: the model's reading of an answer or a change (slots, with the time still in the
user's words), resolved by the app's rules; chips; the preview card's form."""

from buddy.clock import local, to_iso
from buddy.domain.chat.draft import ChatDraft, DraftKind, empty_draft
from buddy.domain.chat.edit_draft import Answer, DraftPatch, apply_answer, apply_patch, set_due, split_choice
from buddy.domain.chat.parse import draft_from_slots

NOW = local(2026, 10, 24, 10)


def draft(kind: DraftKind = "reminder", title: str | None = "call mom", when: str | None = None, *, every: int | None = None, now: object = NOW) -> ChatDraft:
    return draft_from_slots(kind, title=title, when=when, repeat=None, every_minutes=every, now=now)  # type: ignore[arg-type]


def reminder(title: str | None = "call mom", when: str | None = None) -> ChatDraft:
    return draft("reminder", title, when)


class TestHelpers:
    def test_split_choice(self) -> None:
        assert split_choice("at:2025-01-01T10:00") == {"kind": "at", "value": "2025-01-01T10:00"}
        assert split_choice("day:today") == {"kind": "day", "value": "today"}

    def test_set_due_clears_ambiguity_and_flags_past(self) -> None:
        d = reminder()
        d.day = "2026-10-30"
        d.meridiem_options = ["x"]
        d.day_options = ["y"]
        set_due(d, to_iso(local(2026, 10, 24, 9)), NOW)
        assert d.due == to_iso(local(2026, 10, 24, 9))
        assert d.day is None and d.meridiem_options is None and d.day_options is None
        assert d.past is True
        d.rrule = "FREQ=DAILY"
        set_due(d, to_iso(local(2026, 10, 24, 9)), NOW)
        assert d.past is False  # repeating → never "past"


class TestAnswers:
    def test_a_missing_title(self) -> None:
        d = reminder(None, "at 4 pm")
        assert apply_answer(d, Answer(title="call the plumber"), NOW) == []
        assert d.title == "Call the plumber" and d.due == to_iso(local(2026, 10, 24, 16))

    def test_a_missing_time(self) -> None:
        d = reminder()
        assert apply_answer(d, Answer(when="tomorrow at 9am"), NOW) == []
        assert d.due == to_iso(local(2026, 10, 25, 9))

    def test_a_time_the_rules_cant_read_is_reported(self) -> None:
        d = reminder()
        assert apply_answer(d, Answer(when="no idea"), NOW) == ["no idea"]
        assert d.due is None

    def test_a_time_combines_with_a_stored_day(self) -> None:
        d = reminder("pay rent", "on friday")
        assert d.day == "2026-10-30"
        apply_answer(d, Answer(when="3pm"), NOW)
        assert d.due == to_iso(local(2026, 10, 30, 15)) and d.day is None

    def test_am_or_pm(self) -> None:
        d = draft("alarm", None, "at 5")
        assert d.meridiem_options is not None
        apply_answer(d, Answer(when="pm"), NOW)
        assert d.due == to_iso(local(2026, 10, 24, 17))
        d2 = draft("alarm", None, "at 5")
        apply_answer(d2, Answer(when="in the morning"), NOW)
        assert d2.due == to_iso(local(2026, 10, 25, 5))

    def test_a_full_time_answers_am_pm_and_keeps_the_day(self) -> None:
        d = draft_from_slots("reminder", title="Submit timesheet", when="at 9", repeat="every monday", every_minutes=None, now=NOW)
        assert d.meridiem_options is not None
        apply_answer(d, Answer(when="17:30"), NOW)
        assert d.due == to_iso(local(2026, 10, 26, 17, 30))  # keeps monday

    def test_which_day_just_after_midnight(self) -> None:
        small = local(2026, 10, 24, 1, 30)
        d = draft("reminder", "buy bread", "tomorrow at 9am", now=small)
        assert d.day_options is not None
        apply_answer(d, Answer(when="today please"), small)
        assert d.due == to_iso(local(2026, 10, 24, 9))
        d2 = draft("reminder", "buy bread", "tomorrow at 9am", now=small)
        apply_answer(d2, Answer(when="tomorrow"), small)
        assert d2.due == to_iso(local(2026, 10, 25, 9))

    def test_an_everyday_phrase(self) -> None:
        d = reminder()
        apply_answer(d, Answer(when="after lunch"), NOW)
        assert d.due == to_iso(local(2026, 10, 24, 14))

    def test_interval(self) -> None:
        d = draft("interval", "stretch", every=60)
        apply_answer(d, Answer(every_minutes=30), NOW)
        assert d.interval_min == 30
        timed = reminder("stretch", "at 4 pm")
        apply_answer(timed, Answer(every_minutes=20), NOW)
        assert timed.interval_min is None

    def test_no_time_is_only_for_to_dos(self) -> None:
        task = draft("task", "buy milk", "tomorrow at 5pm")
        apply_answer(task, Answer(no_time=True), NOW)
        assert task.due is None and task.no_time is True
        rem = reminder("stretch", "at 4 pm")
        apply_answer(rem, Answer(no_time=True), NOW)
        assert rem.due is not None and rem.no_time is False


class TestChanges:
    def test_rename(self) -> None:
        d = reminder("stretch", "at 4 pm")
        apply_answer(d, Answer(title="standup"), NOW)
        assert d.title == "Standup"

    def test_repeat_on_and_off(self) -> None:
        d = reminder("stretch", "at 4 pm")
        apply_answer(d, Answer(repeat="every day"), NOW)
        assert d.rrule == "FREQ=DAILY"
        apply_answer(d, Answer(no_repeat=True), NOW)
        assert d.rrule is None
        assert apply_answer(d, Answer(repeat="sometimes"), NOW) == ["sometimes"]

    def test_time_change_keeps_the_chosen_day(self) -> None:
        d = reminder("attend a meeting", "tomorrow at 10am")
        assert d.due == to_iso(local(2026, 10, 25, 10))
        apply_answer(d, Answer(when="5:30 pm"), NOW)
        assert d.due == to_iso(local(2026, 10, 25, 17, 30))


class TestApplyPatch:
    def test_applies_fields_and_resets_the_question_budget(self) -> None:
        d = reminder("stretch", "at 4 pm")
        d.asked = 2
        patch: DraftPatch = {"title": "  Stretch legs  ", "due": to_iso(local(2026, 10, 25, 9)), "rrule": "FREQ=DAILY", "remind": False, "emoji": "🧘", "action": True}
        apply_patch(d, patch, NOW)
        assert d.title == "Stretch legs" and d.title_ref is False
        assert d.due == to_iso(local(2026, 10, 25, 9))
        assert d.rrule == "FREQ=DAILY" and d.remind is False and d.emoji == "🧘" and d.action is True
        assert d.asked == 0

    def test_clearing_title_and_due(self) -> None:
        d = reminder("stretch", "at 4 pm")
        apply_patch(d, {"title": "   ", "due": None}, NOW)
        assert d.title is None and d.due is None and d.day is None

    def test_absent_keys_leave_the_draft_alone(self) -> None:
        d = reminder("stretch", "at 4 pm")
        title, due = d.title, d.due
        apply_patch(d, {}, NOW)
        assert d.title == title and d.due == due

    def test_interval_patch(self) -> None:
        d = empty_draft("interval", "every hour stretch")
        apply_patch(d, {"interval_min": 25}, NOW)
        assert d.interval_min == 25
