"""Ported from tests/backend/actions/schedule.test.ts — the DST, weekday,
month-end and active-hours behaviour must survive the language change exactly."""

from __future__ import annotations

from datetime import datetime

import pytest

from buddy.clock import local, to_iso
from buddy.domain.actions.entities import IntervalSchedule, RepeatSchedule
from buddy.domain.actions.input_ import parse_rule, schedule_at, schedule_every
from buddy.domain.actions.schedule import (
    fire_at_for,
    into_active_hours,
    local_at,
    next_interval_due,
    next_repeat_due,
    repeat_slot_after,
)

pytestmark = pytest.mark.usefixtures("ny_tz")


def repeat(at: datetime, rule: str, until: str | None = None) -> RepeatSchedule:
    s = schedule_at(at, parse_rule(rule), 0, until)
    assert isinstance(s, RepeatSchedule)
    return s


class TestCalendarRepeats:
    def test_keeps_nine_local_across_both_dst_changes(self) -> None:
        s = repeat(local(2026, 3, 6, 9), "FREQ=DAILY")
        t = local(2026, 3, 6, 9)
        for _ in range(5):
            nxt = repeat_slot_after(s, t)
            assert nxt is not None
            t = nxt
            wall = t.astimezone()
            assert (wall.hour, wall.minute) == (9, 0)
        assert t.astimezone().day == 11
        fall = repeat(local(2026, 10, 30, 9), "FREQ=DAILY")
        after = repeat_slot_after(fall, local(2026, 11, 1, 8))
        assert after is not None
        wall = after.astimezone()
        assert (wall.day, wall.hour) == (1, 9)

    def test_time_skipped_by_spring_forward_still_fires_that_day(self) -> None:
        s = repeat(local(2026, 3, 7, 2, 30), "FREQ=DAILY")
        t = repeat_slot_after(s, local(2026, 3, 7, 23))
        assert t is not None
        assert t.astimezone().day == 8

    def test_weekly_on_chosen_days_and_every_other_week(self) -> None:
        mon = local(2026, 10, 26, 9)
        s = repeat(mon, "FREQ=WEEKLY;BYDAY=MO,WE,FR")
        nxt = repeat_slot_after(s, mon)
        assert nxt is not None and nxt.astimezone().day == 28
        after_wed = repeat_slot_after(s, local(2026, 10, 28, 10))
        assert after_wed is not None and after_wed.astimezone().day == 30
        fortnight = repeat(mon, "FREQ=WEEKLY;INTERVAL=2")
        nxt2 = repeat_slot_after(fortnight, mon)
        assert nxt2 == local(2026, 11, 9, 9)

    def test_monthly_on_the_31st_lands_on_shorter_months_last_day(self) -> None:
        s = repeat(local(2026, 1, 31, 9), "FREQ=MONTHLY")
        assert repeat_slot_after(s, local(2026, 1, 31, 10)) == local(2026, 2, 28, 9)
        assert repeat_slot_after(s, local(2026, 2, 28, 10)) == local(2026, 3, 31, 9)

    def test_stops_at_its_end_date(self) -> None:
        s = repeat(local(2026, 10, 24, 9), "FREQ=DAILY", to_iso(local(2026, 10, 25, 12)))
        nxt = repeat_slot_after(s, local(2026, 10, 24, 10))
        assert nxt is not None and nxt.astimezone().day == 25
        assert repeat_slot_after(s, local(2026, 10, 25, 10)) is None

    def test_long_absence_yields_latest_passed_slot_not_a_backlog(self) -> None:
        s = repeat(local(2026, 10, 1, 9), "FREQ=DAILY")
        due = next_repeat_due(s, local(2026, 10, 1, 9), local(2026, 10, 10, 12))
        assert due == local(2026, 10, 10, 9)
        after = next_repeat_due(s, local(2026, 10, 10, 9), local(2026, 10, 10, 12))
        assert after is not None and after.astimezone().day == 11


class TestIntervals:
    def test_counts_from_last_answer_never_in_the_past(self) -> None:
        s = schedule_every(45, None)
        base = local(2026, 10, 24, 10)
        assert next_interval_due(s, base, base) == local(2026, 10, 24, 10, 45)
        assert next_interval_due(s, base, local(2026, 10, 24, 15)) == local(2026, 10, 24, 15)

    def test_waits_for_active_hours_including_overnight_windows(self) -> None:
        assert into_active_hours(local(2026, 10, 24, 22, 30), "08:00", "22:00") == local(2026, 10, 25, 8)
        assert into_active_hours(local(2026, 10, 24, 12), "08:00", "22:00") == local(2026, 10, 24, 12)
        assert into_active_hours(local(2026, 10, 24, 23), "22:00", "06:00").astimezone().hour == 23
        assert into_active_hours(local(2026, 10, 24, 12), "22:00", "06:00") == local(2026, 10, 24, 22)

    def test_interval_schedule_is_interval(self) -> None:
        assert isinstance(schedule_every(30, ("08:00", "22:00")), IntervalSchedule)


class TestAlertTime:
    def test_subtracts_lead_no_lead_never_alerts(self) -> None:
        due = local_at(local(2026, 10, 25).date(), "09:00")
        assert fire_at_for(schedule_at(due, None, 10), due) == local(2026, 10, 25, 8, 50)
        assert fire_at_for(schedule_at(due, None, None), due) is None
