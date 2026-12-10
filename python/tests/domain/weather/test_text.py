"""Port of tests/backend/weather/store.test.ts (every case is pure; none needed the test DB).

`set_location`/`forget_location` and the briefing-extra registration touch config and the cache, so they belong to the
service and are not covered here; `location_json` is the pure half of `setLocation`.
"""

import json

from buddy.domain.weather.parse import Place, normalize_forecast
from buddy.domain.weather.text import BriefingClause, Location, briefing_clause, location_json, place_label, rain_soon_text, read_location, weather_sentence
from tests.domain.weather import forecast

SUNNY = normalize_forecast(forecast(code=2, temp=28.4), 0)
RAINY = normalize_forecast(forecast(code=2, temp=28.4, probs=[10, 20, 30, 80, 0, 0]), 0)


def test_the_weather_command() -> None:
    assert weather_sentence(SUNNY, "C", "Sam") == "28° and partly cloudy, Sam."
    assert weather_sentence(RAINY, "F", "") == "83° and partly cloudy. Rain likely around 4 pm."


def test_the_weather_command_on_a_24_hour_clock() -> None:
    assert weather_sentence(RAINY, "C", "", hour12=False) == "28° and partly cloudy. Rain likely around 16:00."


def test_the_briefing_clause_prefers_rain_with_a_longer_detail_line() -> None:
    assert briefing_clause(SUNNY, "C") == BriefingClause(text="28°, partly cloudy.", detail="Weather: 28° (feels like 30°), partly cloudy.")
    assert briefing_clause(RAINY, "C").text == "Rain likely around 4 pm."
    assert briefing_clause(RAINY, "C").detail == "Weather: 28° (feels like 30°), partly cloudy. Rain likely around 4 pm."


def test_the_rain_heads_up_only_before_rain_never_during_it() -> None:
    assert rain_soon_text(RAINY, "Sam") == "Rain expected around 4 pm, Sam. Umbrella?"
    assert rain_soon_text(SUNNY, "Sam") is None
    assert rain_soon_text(normalize_forecast(forecast(code=61, probs=[90, 90, 90, 90, 0, 0]), 0), "") is None


def test_reads_the_stored_location_defensively() -> None:
    assert read_location("") is None
    assert read_location("{bad") is None
    assert read_location('{"lat":true,"lon":-0.13,"label":"London","timezone":"Europe/London"}') is None
    assert read_location("[1]") is None
    loc = read_location('{"lat":51.51,"lon":-0.13,"label":"London","timezone":"Europe/London"}')
    assert loc == Location(lat=51.51, lon=-0.13, label="London", timezone="Europe/London")


def test_a_chosen_place_is_stored_rounded_with_its_label() -> None:
    p = Place(name="London", region="England", country="United Kingdom", lat=51.50853, lon=-0.12574, timezone="Europe/London")
    assert place_label(p) == "London, England, United Kingdom"
    assert place_label(Place(name="Nowhere", region="", country="", lat=0, lon=0, timezone="auto")) == "Nowhere"
    raw = location_json(p)
    assert json.loads(raw) == {"lat": 51.51, "lon": -0.13, "label": "London, England, United Kingdom", "timezone": "Europe/London"}
    assert read_location(raw) == Location(lat=51.51, lon=-0.13, label="London, England, United Kingdom", timezone="Europe/London")
