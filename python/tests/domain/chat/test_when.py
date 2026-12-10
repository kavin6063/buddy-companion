"""Pins the hand-rolled chrono replacement: normalize_time verbatim and every
resolve_when feature (ported from tests/backend/ai/intent.test.ts plus the
behaviours observed from chrono-node in the TS backend)."""

from datetime import datetime, timedelta

from buddy.clock import local
from buddy.domain.chat.when import normalize_time, on_day, resolve_when

NOW = local(2026, 10, 24, 10)  # Saturday 24 Oct 2026, 10:00


class TestNormalizeTime:
    def test_normalizes_spoken_times(self) -> None:
        assert normalize_time("five in the evening") == "5 pm"
        assert normalize_time("alarm for 5") == "alarm at 5"
        assert normalize_time("focus for 25 minutes") == "focus for 25 minutes"
        assert normalize_time("quarter to six") == "5:45"
        assert normalize_time("seven thirty in the morning") == "7:30 am"
        assert normalize_time("half past five") == "5:30"
        assert normalize_time("quarter past nine") == "9:15"
        assert normalize_time("8 o'clock") == "8"
        assert normalize_time("9 at night") == "9 pm"
        assert normalize_time("at 7 a.m.") == "at 7 am"

    def test_leaves_durations_alone(self) -> None:
        assert normalize_time("for 5 minutes") == "for 5 minutes"
        assert normalize_time("for 2 hours") == "for 2 hours"


class TestAmbiguity:
    def test_bare_hours_are_ambiguous_24h_and_ampm_certain(self) -> None:
        m = resolve_when("at 9", NOW).meridiem
        assert m is not None and len(m) == 2
        d = resolve_when("at 21:00", NOW).date
        assert d is not None and d.hour == 21
        d = resolve_when("at 9pm", NOW).date
        assert d is not None and d.hour == 21
        assert resolve_when("at 12", NOW).meridiem is not None

    def test_meridiem_candidates_soonest_first_and_rolled(self) -> None:
        # 9:00 already passed at 10:00 → tomorrow 9 AM; 9 PM is still today → PM comes first
        assert resolve_when("at 9", NOW).meridiem == [local(2026, 10, 24, 21), local(2026, 10, 25, 9)]
        assert resolve_when("at 5", NOW).meridiem == [local(2026, 10, 24, 17), local(2026, 10, 25, 5)]
        # "at 12" → 12 AM (rolled to tomorrow) and 12 PM today
        assert resolve_when("at 12", NOW).meridiem == [local(2026, 10, 24, 12), local(2026, 10, 25, 0)]
        # a named day pins both candidates to it, unrolled
        assert resolve_when("monday at 9", NOW).meridiem == [local(2026, 10, 26, 9), local(2026, 10, 26, 21)]
        assert resolve_when("at 5:30", NOW).meridiem == [local(2026, 10, 24, 17, 30), local(2026, 10, 25, 5, 30)]

    def test_leading_zero_noon_midnight_and_tonight_fix_the_meridiem(self) -> None:
        assert resolve_when("at 07:15", NOW).date == local(2026, 10, 25, 7, 15)  # past → rolled, not ambiguous
        assert resolve_when("at noon", NOW).date == local(2026, 10, 24, 12)
        assert resolve_when("at midnight", NOW).date == local(2026, 10, 25, 0)
        assert resolve_when("tonight at 9", NOW).date == local(2026, 10, 24, 21)


class TestRelative:
    def test_minutes_and_hours(self) -> None:
        assert resolve_when("in 20 minutes", NOW).date == NOW + timedelta(minutes=20)
        assert resolve_when("in an hour", NOW).date == NOW + timedelta(hours=1)
        assert resolve_when("in half an hour", NOW).date == NOW + timedelta(minutes=30)
        assert resolve_when("in 2 hours", NOW).date == NOW + timedelta(hours=2)
        w = resolve_when("in 20 minutes", NOW)
        assert not w.past and w.meridiem is None

    def test_days_and_weeks_are_day_only(self) -> None:
        w = resolve_when("in 2 days", NOW)
        assert w.date is None and w.day == "2026-10-26" and w.has_day
        assert resolve_when("in 3 weeks", NOW).day == "2026-11-14"


class TestDays:
    def test_day_words(self) -> None:
        assert resolve_when("today", NOW).day == "2026-10-24"
        assert resolve_when("tomorrow", NOW).day == "2026-10-25"
        w = resolve_when("day after tomorrow", NOW)
        assert w.day == "2026-10-26" and w.date is None

    def test_tonight_is_a_time(self) -> None:
        w = resolve_when("tonight", NOW)
        assert w.date == local(2026, 10, 24, 20) and w.has_day

    def test_weekdays_forward_with_optional_next(self) -> None:
        assert resolve_when("friday", NOW).day == "2026-10-30"
        assert resolve_when("on friday", NOW).day == "2026-10-30"
        assert resolve_when("next friday", NOW).day == "2026-10-30"
        assert resolve_when("saturday", NOW).day == "2026-10-24"  # today
        assert resolve_when("next saturday", NOW).day == "2026-10-31"

    def test_dates(self) -> None:
        assert resolve_when("2026-11-02", NOW).day == "2026-11-02"
        assert resolve_when("25 oct", NOW).day == "2026-10-25"
        assert resolve_when("oct 25", NOW).day == "2026-10-25"
        assert resolve_when("october 25th", NOW).day == "2026-10-25"
        assert resolve_when("oct 24", NOW).day == "2026-10-24"  # today stays this year
        assert resolve_when("on Oct 23", NOW).day == "2027-10-23"  # already over → next year
        assert resolve_when("on Oct 28 at 3pm", NOW).date == local(2026, 10, 28, 15)

    def test_day_and_time_combine(self) -> None:
        assert resolve_when("tomorrow at 9am", NOW).date == local(2026, 10, 25, 9)
        assert resolve_when("friday 9am", NOW).date == local(2026, 10, 30, 9)
        assert resolve_when("create a task to file taxes by friday 5pm", NOW).date == local(2026, 10, 30, 17)
        assert resolve_when("wake me up at 6:30 am tomorrow", local(2026, 10, 24, 22)).date == local(2026, 10, 25, 6, 30)
        w = resolve_when("tomorrow at 9am", NOW)
        assert w.has_day and not w.past


class TestPartsOfDay:
    def test_defaults_with_roll_to_tomorrow(self) -> None:
        assert resolve_when("in the morning", NOW).date == local(2026, 10, 25, 9)  # 9:00 gone → tomorrow
        assert resolve_when("in the afternoon", NOW).date == local(2026, 10, 24, 15)
        assert resolve_when("this evening", NOW).date == local(2026, 10, 24, 18)
        assert resolve_when("at night", NOW).date == local(2026, 10, 24, 20)

    def test_named_day_pins_the_part_of_day(self) -> None:
        w = resolve_when("tomorrow morning", NOW)
        assert w.date == local(2026, 10, 25, 9) and w.has_day
        assert resolve_when("tomorrow evening", NOW).date == local(2026, 10, 25, 18)


class TestPastAndRolling:
    def test_explicit_past_times_are_flagged(self) -> None:
        w = resolve_when("today at 9am", NOW)
        assert w.date == local(2026, 10, 24, 9) and w.past
        assert resolve_when("today at 10am", NOW).past  # exactly now counts as over

    def test_bare_past_times_roll_forward_instead(self) -> None:
        w = resolve_when("at 9am", NOW)
        assert w.date == local(2026, 10, 25, 9) and not w.past and not w.has_day
        assert resolve_when("at 17:30", local(2026, 10, 24, 18)).date == local(2026, 10, 25, 17, 30)


class TestSmallHours:
    def test_tomorrow_before_4am_offers_both_days(self) -> None:
        now = local(2026, 10, 24, 1, 30)
        w = resolve_when("tomorrow at 9am", now)
        assert w.date == local(2026, 10, 25, 9)
        assert w.day_choice == [local(2026, 10, 24, 9), local(2026, 10, 25, 9)]

    def test_no_choice_when_today_is_already_gone_or_daytime(self) -> None:
        assert resolve_when("tomorrow at 9am", NOW).day_choice is None
        now = local(2026, 10, 24, 1, 30)
        assert resolve_when("tomorrow at 1am", now).day_choice is None  # 1 AM today already over


class TestSpans:
    def test_spans_are_substrings_of_the_normalized_text(self) -> None:
        for text in (
            "remind me at five in the evening to call dad",
            "Set an alarm for 5 PM.",
            "wake me up at 6:30 am tomorrow",
            "on friday remind me at 5pm",
            "every monday at 9 submit timesheet",
            "water the plants in the evening",
            "remind me on Oct 28 at 3pm to renew my passport",
        ):
            norm = normalize_time(text)
            w = resolve_when(text, NOW)
            assert w.spans, text
            for s in w.spans:
                assert s in norm, (text, s)

    def test_separated_day_and_time_give_two_spans_and_the_time_wins(self) -> None:
        w = resolve_when("on friday remind me at 5pm", NOW)
        assert w.spans == ["friday", "at 5pm"]
        assert w.date == local(2026, 10, 24, 17) and not w.has_day

    def test_no_time_means_no_spans(self) -> None:
        w = resolve_when("buy milk", NOW)
        assert w.spans == [] and w.date is None and w.day is None and not w.has_day


class TestHelpers:
    def test_on_day(self) -> None:
        assert on_day("2026-10-30", local(2026, 1, 1, 15, 30)) == local(2026, 10, 30, 15, 30)

    def test_dates_are_local_aware(self) -> None:
        d = resolve_when("tomorrow at 9am", NOW).date
        assert isinstance(d, datetime) and d.tzinfo is not None
