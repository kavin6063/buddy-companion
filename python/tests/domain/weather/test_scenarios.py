"""Port of tests/backend/weather/scenarios.test.ts."""

import pytest

from buddy.clock import local
from buddy.domain.weather.look import CLIMATES, Thresholds, WeatherLook
from buddy.domain.weather.scenarios import SCENARIOS, ScenarioId, is_scenario_id, scenario_look, scenario_weather
from buddy.domain.weather.text import briefing_clause, rain_soon_text, weather_sentence

NOW = local(2026, 10, 27, 13, 0).timestamp() * 1000


@pytest.mark.parametrize(("name", "t"), list(CLIMATES.items()))
def test_every_scenario_wears_what_it_promises(name: str, t: Thresholds) -> None:
    def wear(id_: ScenarioId) -> WeatherLook:
        return scenario_look(scenario_weather(id_, t, NOW), t)

    assert wear("clear") == WeatherLook()
    assert wear("cloudy") == WeatherLook()
    assert wear("rain_soon") == WeatherLook(hand="umbrella", rain_particles=False)
    assert wear("rain") == WeatherLook(hand="umbrella", rain_particles=True)
    assert wear("storm") == WeatherLook(hand="umbrella", rain_particles=True)
    assert wear("cold").neck == "scarf"
    assert wear("snow").neck == "scarf"
    assert wear("snow").hand is None
    assert wear("hot").face == "sunglasses"


def test_only_rain_soon_gets_the_heads_up_and_the_briefing_clause_mentions_it() -> None:
    t = CLIMATES["tropical"]
    assert rain_soon_text(scenario_weather("rain_soon", t, NOW), "Sam") == "Rain expected around 2 pm, Sam. Umbrella?"
    assert briefing_clause(scenario_weather("rain_soon", t, NOW), "C").text == "Rain likely around 2 pm."
    for id_ in ("clear", "rain", "storm", "cold", "hot"):
        assert rain_soon_text(scenario_weather(id_, t, NOW), "Sam") is None
    assert weather_sentence(scenario_weather("storm", t, NOW), "C", "") == "29° and thunderstorms."


def test_scenario_ids_are_recognised() -> None:
    assert all(is_scenario_id(s.id) for s in SCENARIOS)
    assert not is_scenario_id("tornado")
    assert scenario_weather("rain_soon", CLIMATES["temperate"], NOW, hour=23).rain_at_hour == 0
