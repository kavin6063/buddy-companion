"""Sample weather for previews (Settings → Weather → Preview): every look the buddy can wear, without the network.

Port of src/backend/weather/scenarios.ts. Pure; the overlay shows a scenario for a few seconds instead of the real
forecast.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Final, Literal, TypeGuard, get_args

from buddy.domain.weather.codes import js_round
from buddy.domain.weather.look import Thresholds, WeatherLook, fresh_look, next_look
from buddy.domain.weather.parse import WeatherNow

ScenarioId = Literal["clear", "cloudy", "rain_soon", "rain", "storm", "cold", "snow", "hot"]


@dataclass(frozen=True, slots=True)
class Scenario:
    id: ScenarioId
    label: str
    expect: str
    """What the buddy should wear (for the button hint)."""


SCENARIOS: Final[tuple[Scenario, ...]] = (
    Scenario("clear", "Clear", "nothing"),
    Scenario("cloudy", "Cloudy", "nothing"),
    Scenario("rain_soon", "Rain soon", "umbrella, heads-up"),
    Scenario("rain", "Rain", "umbrella + raindrops"),
    Scenario("storm", "Storm", "umbrella + raindrops"),
    Scenario("cold", "Cold", "scarf"),
    Scenario("snow", "Snow", "scarf"),
    Scenario("hot", "Hot & sunny", "sunglasses"),
)

assert {s.id for s in SCENARIOS} == set(get_args(ScenarioId))


def is_scenario_id(v: str) -> TypeGuard[ScenarioId]:
    return any(s.id == v for s in SCENARIOS)


def scenario_weather(id_: ScenarioId, t: Thresholds, now: float, hour: int | None = None) -> WeatherNow:
    """A forecast for the scenario, with temperatures placed around the user's own thresholds so it always triggers.

    ``hour`` defaults to the Mac's local hour at ``now`` (epoch ms), used for the "rain soon" hour.
    """
    h = datetime.fromtimestamp(now / 1000).hour if hour is None else hour
    mild = js_round((t.cold_c + t.hot_c) / 2)
    base = WeatherNow(
        temp_c=mild,
        apparent_c=mild,
        code=0,
        is_day=True,
        rain_at_hour=None,
        max_precip_next_1h=0,
        max_precip_next_2h=0,
        fetched_at=now,
        timezone="preview",
    )
    match id_:
        case "clear":
            return base
        case "cloudy":
            return replace(base, code=3)
        case "rain_soon":
            return replace(base, code=3, rain_at_hour=(h + 1) % 24, max_precip_next_1h=75, max_precip_next_2h=85)
        case "rain":
            return replace(base, code=63, temp_c=mild - 2, apparent_c=mild - 3, max_precip_next_1h=95, max_precip_next_2h=95)
        case "storm":
            return replace(base, code=95, max_precip_next_1h=100, max_precip_next_2h=100)
        case "cold":
            return replace(base, code=2, temp_c=t.cold_c - 1, apparent_c=t.cold_c - 3)
        case "snow":
            return replace(base, code=73, temp_c=-2, apparent_c=-6)
        case "hot":
            return replace(base, code=0, temp_c=t.hot_c + 1, apparent_c=t.hot_c + 3)


def scenario_look(w: WeatherNow, t: Thresholds) -> WeatherLook:
    """What the buddy wears for a scenario, straight away (previews skip the 20-minute dwell)."""
    return next_look(w, t, fresh_look(), w.fetched_at).look
