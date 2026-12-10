"""Port of the "refresh policy" block of tests/backend/weather/weather.test.ts."""

from buddy.domain.weather.parse import normalize_forecast
from buddy.domain.weather.refresh import WEATHER, due_on_resume, fresh_refresh, is_stale, on_failure, on_success, refresh_ms
from tests.domain.weather import forecast

MIN = 60_000


def test_backs_off_1_2_4_up_to_60_minutes_and_keeps_the_last_good_data() -> None:
    good = normalize_forecast(forecast(), 0)
    s = on_success(good, 0, refresh_ms("20"))
    assert s.next_at == 20 * MIN
    waits: list[float] = []
    for _ in range(8):
        s = on_failure(s, "offline", 1000)
        waits.append((s.next_at - 1000) / MIN)
    assert waits == [1, 2, 4, 8, 16, 32, 60, 60]
    assert s.last is good
    assert s.last_error == "offline"


def test_data_older_than_3_h_is_stale() -> None:
    w = normalize_forecast(forecast(), 0)
    assert not is_stale(w, WEATHER.stale_ms)
    assert is_stale(w, WEATHER.stale_ms + 1)
    assert is_stale(None, 0)


def test_clamps_the_refresh_minutes_to_10_60_and_refreshes_on_resume_only_when_due() -> None:
    assert [refresh_ms("5"), refresh_ms("abc"), refresh_ms("90")] == [10 * MIN, 20 * MIN, 60 * MIN]
    assert [refresh_ms(""), refresh_ms("0"), refresh_ms("30")] == [20 * MIN, 20 * MIN, 30 * MIN]
    s = on_success(normalize_forecast(forecast(), 0), 0, 20 * MIN)
    assert not due_on_resume(s, 10 * MIN, 20 * MIN)
    assert due_on_resume(s, 20 * MIN, 20 * MIN)


def test_a_fresh_state_starts_from_the_cache_and_is_due_at_once() -> None:
    s = fresh_refresh(None)
    assert (s.last, s.failures, s.last_error, s.next_at) == (None, 0, "", 0)
    assert due_on_resume(s, 0, 20 * MIN)
