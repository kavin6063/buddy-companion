"""From the model's slots (kind, title, the time as the user said it, a repeat, an interval) to a draft: every
phrase is resolved by the app's own rules (the date parser, everyday phrases, repeats), never by the model."""

from datetime import timedelta
from typing import TypedDict

import pytest

from buddy.clock import local, to_iso
from buddy.domain.chat.draft import DraftKind
from buddy.domain.chat.parse import draft_from_slots, repeat_rule, vague_time


class Expect(TypedDict, total=False):
    title: str
    due: tuple[int, int, int, int, int]
    day: str
    rrule: str
    interval_min: int
    options: list[tuple[int, int, int, int, int]]
    past: bool
    no_title: bool


class Slots(TypedDict, total=False):
    title: str
    when: str
    repeat: str
    every: int


NOW = (2026, 10, 24, 10, 0)
SMALL = (2026, 10, 24, 1, 30)

# kind, slots, now, expected draft
FIXTURES: list[tuple[DraftKind, Slots, tuple[int, int, int, int, int], Expect]] = [
    ("alarm", {"when": "5 PM"}, NOW, {"title": "Alarm", "due": (2026, 10, 24, 17, 0)}),
    ("alarm", {"title": "Wake up", "when": "at 5 PM"}, (2026, 10, 24, 18, 0), {"title": "Wake up", "due": (2026, 10, 25, 17, 0)}),
    ("alarm", {"when": "6:30 am tomorrow"}, (2026, 10, 24, 22, 0), {"due": (2026, 10, 25, 6, 30)}),
    ("alarm", {"when": "at 5"}, NOW, {"options": [(2026, 10, 24, 17, 0), (2026, 10, 25, 5, 0)]}),
    ("alarm", {"when": "at five"}, NOW, {"options": [(2026, 10, 24, 17, 0), (2026, 10, 25, 5, 0)]}),
    ("alarm", {"when": "17:30"}, NOW, {"due": (2026, 10, 24, 17, 30)}),
    ("alarm", {"title": "standup", "when": "7:15 am"}, NOW, {"title": "Standup", "due": (2026, 10, 25, 7, 15)}),
    ("reminder", {"when": "five in the evening"}, NOW, {"no_title": True, "due": (2026, 10, 24, 17, 0)}),
    ("reminder", {"title": "call dad", "when": "at 5 in the evening"}, NOW, {"title": "Call dad", "due": (2026, 10, 24, 17, 0)}),
    ("water", {"every": 45}, NOW, {"title": "Drink water", "interval_min": 45}),
    ("interval", {"title": "stretch", "every": 60}, NOW, {"title": "Stretch", "interval_min": 60}),
    ("reminder", {"title": "Attend a meeting", "when": "tomorrow at 10 AM"}, NOW, {"title": "Attend a meeting", "due": (2026, 10, 25, 10, 0)}),
    (
        "reminder",
        {"title": "Submit timesheet", "when": "at 9", "repeat": "every monday"},
        NOW,
        {"rrule": "FREQ=WEEKLY;BYDAY=MO", "options": [(2026, 10, 26, 9, 0), (2026, 10, 26, 21, 0)]},
    ),
    ("reminder", {"title": "Submit timesheet", "when": "9am", "repeat": "every monday"}, NOW, {"rrule": "FREQ=WEEKLY;BYDAY=MO", "due": (2026, 10, 26, 9, 0)}),
    ("reminder", {"title": "Take meds", "when": "8 pm", "repeat": "every day"}, NOW, {"rrule": "FREQ=DAILY", "due": (2026, 10, 24, 20, 0)}),
    ("reminder", {"title": "Standup", "when": "10am", "repeat": "every weekday"}, NOW, {"rrule": "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"}),
    ("reminder", {"title": "Call mom"}, NOW, {"title": "Call mom"}),
    ("reminder", {"title": "Pay rent", "when": "on friday"}, NOW, {"day": "2026-10-30"}),
    ("reminder", {"title": "Renew my passport", "when": "on Oct 28 at 3pm"}, NOW, {"due": (2026, 10, 28, 15, 0)}),
    ("reminder", {"title": "Check the oven", "when": "in 20 minutes"}, NOW, {"due": (2026, 10, 24, 10, 20)}),
    ("reminder", {"title": "Take meds", "when": "in 45 minutes"}, NOW, {"due": (2026, 10, 24, 10, 45)}),
    ("reminder", {"title": "Water the plants", "when": "this evening"}, NOW, {"due": (2026, 10, 24, 18, 0)}),
    ("reminder", {"title": "Lock the door", "when": "tonight at 9"}, NOW, {"due": (2026, 10, 24, 21, 0)}),
    ("reminder", {"title": "Eat lunch", "when": "at noon"}, NOW, {"due": (2026, 10, 24, 12, 0)}),
    ("reminder", {"title": "Leave", "when": "at half past five"}, NOW, {"options": [(2026, 10, 24, 17, 30), (2026, 10, 25, 5, 30)]}),
    ("reminder", {"title": "Send the report", "when": "today at 9am"}, NOW, {"past": True}),
    ("reminder", {"title": "Buy bread", "when": "tomorrow at 9am"}, SMALL, {"due": (2026, 10, 25, 9, 0)}),
    ("task", {"title": "buy milk"}, NOW, {"title": "Buy milk"}),
    ("task", {"title": "File taxes", "when": "by friday 5pm"}, NOW, {"due": (2026, 10, 30, 17, 0)}),
    ("reminder", {"title": "Call the plumber", "when": "after lunch"}, NOW, {"due": (2026, 10, 24, 14, 0)}),
    ("reminder", {"title": "Take my vitamins", "when": "before bed"}, NOW, {"due": (2026, 10, 24, 22, 0)}),
    ("reminder", {"title": "Send the invoice", "when": "at the end of the day"}, NOW, {"due": (2026, 10, 24, 17, 0)}),
    ("reminder", {"title": "Wash the dishes", "when": "tomorrow after dinner"}, NOW, {"due": (2026, 10, 25, 20, 0)}),
    ("reminder", {"title": "Book tickets", "when": "at lunch"}, (2026, 10, 24, 15, 0), {"due": (2026, 10, 25, 13, 0)}),
    ("reminder", {"title": "Submit the report", "when": "by the end of the week"}, NOW, {"due": (2026, 10, 30, 17, 0)}),
]


@pytest.mark.parametrize(("kind", "slots", "now", "expect"), FIXTURES, ids=[f"{f[0]}-{f[1].get('when') or f[1].get('title') or f[1].get('every')}" for f in FIXTURES])
def test_slots_resolve_to_a_draft(kind: DraftKind, slots: Slots, now: tuple[int, int, int, int, int], expect: Expect) -> None:
    d = draft_from_slots(kind, title=slots.get("title"), when=slots.get("when"), repeat=slots.get("repeat"), every_minutes=slots.get("every"), now=local(*now))
    assert d.kind == kind
    if "title" in expect:
        assert d.title == expect["title"]
    if expect.get("no_title"):
        assert d.title is None
    if "due" in expect:
        assert d.due == to_iso(local(*expect["due"]))
    if "day" in expect:
        assert d.day == expect["day"]
    if "rrule" in expect:
        assert d.rrule == expect["rrule"]
    if "interval_min" in expect:
        assert d.interval_min == expect["interval_min"]
    if "options" in expect:
        assert d.meridiem_options == [to_iso(local(*o)) for o in expect["options"]]
    if expect.get("past"):
        assert d.past is True


def test_thirty_seconds_keeps_its_seconds() -> None:
    d = draft_from_slots("alarm", title=None, when="in 30 seconds", repeat=None, every_minutes=None, now=local(2026, 10, 24, 10, 0))
    assert d.due == to_iso(local(2026, 10, 24, 10, 0) + timedelta(seconds=30))


def test_small_hours_tomorrow_offers_both_days() -> None:
    d = draft_from_slots("reminder", title="Buy bread", when="tomorrow at 9am", repeat=None, every_minutes=None, now=local(*SMALL))
    assert d.day_options == [to_iso(local(2026, 10, 24, 9)), to_iso(local(2026, 10, 25, 9))]


class TestDraftDefaults:
    def test_kind_defaults(self) -> None:
        now = local(*NOW)

        def make(kind: DraftKind, **slots: object) -> object:
            return draft_from_slots(kind, title=None, when=None, repeat=None, every_minutes=None, now=now, **slots)  # type: ignore[arg-type]

        task = draft_from_slots("task", title="Buy milk", when=None, repeat=None, every_minutes=None, now=now)
        assert task.remind is False and task.action is False
        alarm = draft_from_slots("alarm", title=None, when="17:30", repeat=None, every_minutes=None, now=now)
        assert alarm.remind is True and alarm.action is True and alarm.title == "Alarm"
        water = draft_from_slots("water", title=None, when=None, repeat=None, every_minutes=30, now=now)
        assert water.action is True and water.title == "Drink water"
        rem = draft_from_slots("reminder", title="call mom", when=None, repeat=None, every_minutes=None, now=now, source="remind me to call mom")
        assert rem.remind is True and rem.action is False and rem.title == "Call mom" and rem.source == "remind me to call mom"
        assert make("interval").interval_min is None  # type: ignore[attr-defined]

    def test_out_of_range_intervals_are_dropped_so_the_draft_asks(self) -> None:
        now = local(*NOW)
        assert draft_from_slots("interval", title="Stretch", when=None, repeat=None, every_minutes=0, now=now).interval_min is None
        assert draft_from_slots("interval", title="Stretch", when=None, repeat=None, every_minutes=5000, now=now).interval_min is None

    def test_wire_shape_keeps_camel_case(self) -> None:
        d = draft_from_slots("alarm", title=None, when="at 5", repeat=None, every_minutes=None, now=local(*NOW))
        j = d.to_json()
        assert j["intervalMin"] is None and j["attachTaskId"] is None and j["titleRef"] is False
        assert j["meridiemOptions"] == d.meridiem_options and j["dayOptions"] is None
        from buddy.domain.chat.draft import ChatDraft

        assert ChatDraft.from_json(j) == d


class TestVagueTime:
    NOW = local(2026, 10, 24, 10)

    def test_maps_phrases_to_hours(self) -> None:
        assert vague_time("after lunch", self.NOW) == local(2026, 10, 24, 14)
        assert vague_time("before bed", self.NOW) == local(2026, 10, 24, 22)
        assert vague_time("at breakfast", self.NOW) == local(2026, 10, 25, 8)  # 8:00 gone → tomorrow
        assert vague_time("end of the week", self.NOW) == local(2026, 10, 30, 17)
        assert vague_time("end of the month", self.NOW) == local(2026, 10, 31, 17)
        assert vague_time("whenever", self.NOW) is None

    def test_day_pins_the_date_without_rolling(self) -> None:
        assert vague_time("after dinner", self.NOW, "2026-10-25") == local(2026, 10, 25, 20)
        assert vague_time("before work", self.NOW, "2026-10-24") == local(2026, 10, 24, 8)


class TestRepeatRule:
    def test_maps_words(self) -> None:
        assert repeat_rule("every monday at 9") == ("FREQ=WEEKLY;BYDAY=MO", "every monday")
        assert repeat_rule("every morning") == ("FREQ=DAILY", "every morning")
        assert repeat_rule("daily") == ("FREQ=DAILY", "daily")
        assert repeat_rule("on weekdays") == ("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "on weekdays")
        assert repeat_rule("every weekend") == ("FREQ=WEEKLY;BYDAY=SA,SU", "every weekend")
        assert repeat_rule("fridays") == ("FREQ=WEEKLY;BYDAY=FR", "fridays")
        assert repeat_rule("every week") == ("FREQ=WEEKLY", "every week")
        assert repeat_rule("every month") == ("FREQ=MONTHLY", "every month")
        assert repeat_rule("no repeats here") == (None, None)


class TestTitlesDontCarryTheTime:
    """The time belongs in `when`; a title that repeats it is trimmed, and one that is only a time is no title (the app asks)."""

    def make(self, title: str, when: str = "in one minute") -> object:
        return draft_from_slots("reminder", title=title, when=when, repeat=None, every_minutes=None, now=local(*NOW))

    def test_a_title_that_is_only_the_time_is_no_title(self) -> None:
        assert self.make("One minute").title is None  # type: ignore[attr-defined]
        assert self.make("In one minute").title is None  # type: ignore[attr-defined]

    def test_the_time_is_cut_from_a_title(self) -> None:
        assert self.make("Call mom tomorrow at 9am", "tomorrow at 9am").title == "Call mom"  # type: ignore[attr-defined]

    def test_a_title_without_a_time_is_kept(self) -> None:
        assert self.make("Stretch").title == "Stretch"  # type: ignore[attr-defined]
        assert self.make("Pay the 5 bills").title == "Pay the 5 bills"  # type: ignore[attr-defined]


def test_a_repeating_kind_with_a_time_but_no_interval_is_a_one_time_reminder() -> None:
    now = local(*NOW)
    d = draft_from_slots("water", title=None, when="in two minutes", repeat=None, every_minutes=None, now=now)
    assert (d.kind, d.title, d.due, d.interval_min) == ("reminder", "Drink water", to_iso(local(2026, 10, 24, 10, 2)), None)
    stretch = draft_from_slots("interval", title="Stretch", when="at 5pm", repeat=None, every_minutes=None, now=now)
    assert stretch.kind == "reminder" and stretch.due == to_iso(local(2026, 10, 24, 17))
    # with an interval it stays a repeating reminder, and with neither the draft asks how often
    assert draft_from_slots("water", title=None, when=None, repeat=None, every_minutes=30, now=now).kind == "water"
    assert draft_from_slots("water", title=None, when=None, repeat=None, every_minutes=None, now=now).kind == "water"
