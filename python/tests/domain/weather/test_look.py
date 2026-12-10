"""Port of the "what to wear (PRD Tier 2 §4.15)" block of tests/backend/weather/weather.test.ts."""

from dataclasses import replace
from typing import Any

from buddy.domain.weather.look import CLIMATES, DWELL_MS, WeatherLook, equipped_context, fresh_look, next_look, thresholds
from buddy.domain.weather.parse import WeatherNow, normalize_forecast
from tests.domain.weather import forecast

MIN = 60_000
T = CLIMATES["temperate"]


def at(code: int, **extra: Any) -> WeatherNow:
    return replace(normalize_forecast(forecast(code=code), 0), **extra)


def test_umbrella_for_rain_and_storms_scarf_for_snow() -> None:
    def wear(code: int) -> WeatherLook:
        return next_look(at(code, apparent_c=20), T, fresh_look(), 0).look

    assert not wear(0).rain_particles
    assert wear(3).hand is None
    assert (wear(61).hand, wear(61).rain_particles) == ("umbrella", True)
    assert wear(95).hand == "umbrella"
    assert wear(71).neck == "scarf"
    assert wear(71).hand is None


def test_scarf_on_at_12_stays_through_14_off_at_15() -> None:
    st = fresh_look()
    out: list[bool] = []
    for i, apparent_c in enumerate([13, 12, 13, 14, 15]):
        st = next_look(at(1, apparent_c=apparent_c), T, st, i * DWELL_MS)
        out.append(st.look.neck == "scarf")
    assert out == [False, True, True, True, False]


def test_umbrella_at_65_stays_at_40_releases_at_25() -> None:
    st = fresh_look()
    out: list[bool] = []
    for i, p in enumerate([20, 65, 40, 25]):
        st = next_look(at(2, max_precip_next_1h=p, max_precip_next_2h=p), T, st, i * DWELL_MS)
        out.append(st.look.hand == "umbrella")
    assert out == [False, True, True, False]


def test_a_slot_changes_at_most_once_per_20_minutes() -> None:
    st = next_look(at(61), T, fresh_look(), 0)
    assert st.look.hand == "umbrella"
    st = next_look(at(0, max_precip_next_2h=0), T, st, 19 * MIN)
    assert st.look.hand == "umbrella"
    st = next_look(at(0, max_precip_next_2h=0), T, st, 21 * MIN)
    assert st.look.hand is None


def test_sunglasses_need_daytime_a_mostly_clear_sky_and_the_hot_threshold() -> None:
    tropical = CLIMATES["tropical"]
    assert next_look(at(1, apparent_c=36), tropical, fresh_look(), 0).look.face == "sunglasses"
    assert next_look(at(1, apparent_c=36, is_day=False), tropical, fresh_look(), 0).look.face is None
    assert next_look(at(3, apparent_c=36), tropical, fresh_look(), 0).look.face is None


def test_reads_presets_and_custom_thresholds_falling_back_when_cold_is_not_below_hot() -> None:
    assert thresholds({"weather_climate": "tropical", "weather_cold_c": "0", "weather_hot_c": "0"}) == CLIMATES["tropical"]
    assert thresholds({"weather_climate": "custom", "weather_cold_c": "5", "weather_hot_c": "28"}) == replace(T, cold_c=5, hot_c=28)
    assert thresholds({"weather_climate": "custom", "weather_cold_c": "30", "weather_hot_c": "28"}) == CLIMATES["temperate"]
    assert thresholds({"weather_climate": "custom", "weather_cold_c": "abc", "weather_hot_c": "28"}) == CLIMATES["temperate"]


def test_names_the_small_talk_context_of_a_newly_worn_item() -> None:
    worn = WeatherLook(hand="umbrella", rain_particles=True)
    assert equipped_context(WeatherLook(), worn) == "rain"
    assert equipped_context(worn, worn) is None


def test_the_look_serialises_without_empty_slots() -> None:
    assert WeatherLook(hand="umbrella", rain_particles=True).to_json() == {"hand": "umbrella", "rainParticles": True}
