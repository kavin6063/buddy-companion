"""Ports the parseWhen/toRRule cases from tests/backend/logic.test.ts and the
extractEveryMinutes cases from tests/backend/ai/water.test.ts."""

from datetime import timedelta

from buddy.clock import local
from buddy.domain.chat.time_ import canonical_relative, describe_when, extract_every_minutes, number_from_words, parse_when, to_rrule

NOW = local(2026, 10, 24, 10)  # a Saturday


class TestParseWhen:
    def test_parses_relative_phrases(self) -> None:
        assert parse_when("in 2 hours", NOW) == NOW + timedelta(hours=2)
        assert parse_when("in 30 minutes", NOW) == NOW + timedelta(minutes=30)
        assert parse_when("in an hour", NOW) == NOW + timedelta(hours=1)
        assert parse_when("in half an hour", NOW) == NOW + timedelta(minutes=30)
        t = parse_when("tomorrow at 9am", NOW)
        assert t == local(2026, 10, 25, 9)
        f = parse_when("friday 17:30", NOW)
        assert f == local(2026, 10, 30, 17, 30)

    def test_day_words(self) -> None:
        assert parse_when("today", NOW) == NOW
        assert parse_when("tonight", NOW) == local(2026, 10, 24, 20)
        assert parse_when("tomorrow", NOW) == local(2026, 10, 25, 9)
        assert parse_when("next monday", NOW) == local(2026, 10, 26, 9)
        assert parse_when("saturday", NOW) == local(2026, 10, 31, 9)  # same weekday → next week

    def test_rolls_bare_past_times_to_tomorrow(self) -> None:
        assert parse_when("9am", NOW) == local(2026, 10, 25, 9)
        assert parse_when("at 11", NOW) == local(2026, 10, 24, 11)

    def test_parses_iso_local_strings_and_rejects_junk(self) -> None:
        d = parse_when("2026-10-26T08:15", NOW)
        assert d == local(2026, 10, 26, 8, 15)
        assert parse_when("2026-10-26", NOW) == local(2026, 10, 26, 9)  # date-only → 9am
        assert parse_when("", NOW) is None
        assert parse_when(None, NOW) is None
        assert parse_when("null", NOW) is None
        assert parse_when("whenever", NOW) is None


class TestSpokenDurations:
    def test_number_words_after_and_from_now_read_like_digits(self) -> None:
        assert parse_when("in one minute", NOW) == NOW + timedelta(minutes=1)
        assert parse_when("in two minutes", NOW) == NOW + timedelta(minutes=2)
        assert parse_when("after five minutes", NOW) == NOW + timedelta(minutes=5)
        assert parse_when("forty five minutes from now", NOW) == NOW + timedelta(minutes=45)
        assert parse_when("an hour later", NOW) == NOW + timedelta(hours=1)
        assert parse_when("in twenty-five mins", NOW) == NOW + timedelta(minutes=25)
        assert parse_when("one week from now", NOW) == NOW + timedelta(weeks=1)

    def test_rewrites_only_durations(self) -> None:
        assert canonical_relative("remind me in one minute to stretch") == "remind me in 1 minute to stretch"
        assert canonical_relative("in half an hour") == "in half an hour"
        for unrelated in ("call mom at five", "buy two apples in the evening", "one day at a time", "in one of these"):
            assert canonical_relative(unrelated) == unrelated

    def test_number_words(self) -> None:
        assert [number_from_words(w) for w in ("five", "Forty-Five", "forty five", "sixty", "twenty")] == [5, 45, 45, 60, 20]
        assert number_from_words("sixty one") == 61
        assert [number_from_words(w) for w in ("seventy", "some", "twenty twenty")] == [None, None, None]


class TestToRRule:
    def test_maps_phrases(self) -> None:
        assert to_rrule("weekdays") == "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
        assert to_rrule("every monday") == "FREQ=WEEKLY;BYDAY=MO"
        assert to_rrule("daily") == "FREQ=DAILY"
        assert to_rrule("every week") == "FREQ=WEEKLY"
        assert to_rrule("monthly") == "FREQ=MONTHLY"
        assert to_rrule("rrule:freq=weekly;byday=we") == "FREQ=WEEKLY;BYDAY=WE"
        assert to_rrule("none") is None
        assert to_rrule(None) is None
        assert to_rrule("sometimes") is None


class TestDescribeWhen:
    def test_describes_days_relative_to_now(self) -> None:
        assert describe_when(local(2026, 10, 24, 18), NOW) == "today at 6:00 PM"
        assert describe_when(local(2026, 10, 25, 9), NOW) == "tomorrow at 9:00 AM"
        assert describe_when(local(2026, 10, 30, 17, 30), NOW) == "on Friday at 5:30 PM"
        assert describe_when(local(2026, 11, 3, 10), NOW) == "on 3 Nov at 10:00 AM"


class TestExtractEveryMinutes:
    def test_extracts_intervals(self) -> None:
        assert extract_every_minutes("drink water every 30 minutes") == 30
        assert extract_every_minutes("every 2 hours") == 120
        assert extract_every_minutes("every hour") == 60
        assert extract_every_minutes("every half hour") == 30
        assert extract_every_minutes("every half an hour") == 30
        assert extract_every_minutes("every 45 min") == 45
        assert extract_every_minutes("every day") is None
        assert extract_every_minutes("every 0 minutes") is None
        assert extract_every_minutes("every 48 hours") is None
