"""The pure half of src/backend/mood/store.ts (logMood's reply and gentle mode). The DB cases of
tests/backend/mood/model.test.ts belong to the repository and are ported there."""

from datetime import datetime

from buddy.clock import local
from buddy.domain.mood.reply import FALLBACK, is_mood_score, mood_reply


def ms(dt: datetime) -> int:
    return round(dt.timestamp() * 1000)


def fallback(_ctx: str, fb: str) -> str:
    return fb


def test_accepts_only_whole_scores_from_1_to_5() -> None:
    assert [is_mood_score(n) for n in (1, 3, 5, 3.0)] == [True, True, True, True]
    assert [is_mood_score(n) for n in (0, 6, 2.5, True, "3", None)] == [False] * 6


def test_replies_by_band_with_the_fallback_when_the_bank_has_nothing() -> None:
    now = local(2026, 10, 27, 12)
    assert mood_reply(1, gentle_enabled=True, now=now, pick=fallback).reply == "Thanks for telling me. I'm right here."
    assert mood_reply(3, gentle_enabled=True, now=now, pick=fallback).reply == "Okay is okay. Thanks."
    assert mood_reply(5, gentle_enabled=True, now=now, pick=fallback).reply == "Love that for you!"
    assert set(FALLBACK) == {"low", "mid", "high"}


def test_asks_the_line_picker_for_the_band_context() -> None:
    asked: list[str] = []

    def pick(ctx: str, _fb: str) -> str:
        asked.append(ctx)
        return "from bank"

    r = mood_reply(4, gentle_enabled=True, now=local(2026, 10, 27, 12), pick=pick)
    assert (r.band, r.reply, asked) == ("high", "from bank", ["mood.high"])


def test_a_low_score_turns_gentle_mode_on_until_04_00_next() -> None:
    assert mood_reply(2, gentle_enabled=True, now=local(2026, 10, 27, 12), pick=fallback).gentle_until_ms == ms(local(2026, 10, 28, 4))
    # 01:00 is still the previous logical day, so gentle mode ends at 04:00 the same morning
    assert mood_reply(1, gentle_enabled=True, now=local(2026, 10, 28, 1), pick=fallback).gentle_until_ms == ms(local(2026, 10, 28, 4))


def test_no_gentle_mode_when_disabled_or_for_an_okay_score() -> None:
    now = local(2026, 10, 27, 12)
    assert mood_reply(1, gentle_enabled=False, now=now, pick=fallback).gentle_until_ms is None
    assert mood_reply(3, gentle_enabled=True, now=now, pick=fallback).gentle_until_ms is None
