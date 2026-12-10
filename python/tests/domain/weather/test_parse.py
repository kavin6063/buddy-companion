"""Port of the "WMO codes" and "Open-Meteo client" blocks of tests/backend/weather/weather.test.ts (pure parts)."""

import json
import re

import pytest

from buddy.domain.weather.codes import condition_label, fmt_hour, is_rain, is_snow, js_number, js_round, to_display_temp
from buddy.domain.weather.parse import FORECAST_URL, GEO_URL, WeatherNow, normalize_forecast, parse_places, read_weather_json, to_fixed2
from tests.domain.weather import forecast


def test_maps_codes_to_labels_rain_and_snow() -> None:
    assert [condition_label(c) for c in [0, 2, 45, 55, 63, 71, 81, 95]] == [
        "clear",
        "partly cloudy",
        "foggy",
        "drizzling",
        "raining",
        "snowing",
        "showers",
        "thunderstorms",
    ]
    assert all(is_rain(c) for c in [61, 95, 80])
    assert all(is_snow(c) for c in [71, 85])
    assert not is_rain(3)


def test_formats_hours_and_temperatures() -> None:
    assert [fmt_hour(16), fmt_hour(0), fmt_hour(16, False)] == ["4 pm", "12 am", "16:00"]
    assert [to_display_temp(28.4, "C"), to_display_temp(28.4, "F")] == ["28°", "83°"]


def test_temperatures_round_halves_up_like_javascript() -> None:
    assert [js_round(2.5), js_round(-2.5), js_round(0.5)] == [3, -2, 1]
    assert to_display_temp(-0.5, "C") == "0°"


def test_config_numbers_read_like_javascript_number() -> None:
    assert [js_number(""), js_number(" 5 "), js_number("0x10")] == [0, 5, 16]
    assert all(js_number(s) != js_number(s) for s in ["abc", "inf", "1_0"])


def test_rounds_coordinates_to_2_decimals_in_the_request() -> None:
    assert re.search(r"latitude=51\.51&longitude=-0\.13", FORECAST_URL(51.50853, -0.12574))


def test_to_fixed_breaks_ties_away_from_zero_like_javascript() -> None:
    assert [to_fixed2(0.125), to_fixed2(1.005), to_fixed2(-0.125), to_fixed2(77.0)] == ["0.13", "1.00", "-0.13", "77.00"]


def test_geocoding_url_encodes_like_encode_uri_component() -> None:
    assert GEO_URL("São Paulo (BR)!") == "https://geocoding-api.open-meteo.com/v1/search?name=S%C3%A3o%20Paulo%20(BR)!&count=5&language=en&format=json"


def test_normalises_the_forecast_using_the_apis_own_local_time_strings() -> None:
    w = normalize_forecast(forecast(probs=[10, 20, 75, 80, 0, 0]), 1000)
    assert w == WeatherNow(
        temp_c=28, apparent_c=30, code=2, is_day=True, rain_at_hour=15, max_precip_next_1h=20, max_precip_next_2h=75, fetched_at=1000, timezone="Europe/London"
    )


def test_hours_past_midnight_count_as_hours_ahead() -> None:
    w = normalize_forecast(
        forecast(hour=22, probs=[0, 0, 0, 0])
        | {"hourly": {"time": ["2026-10-27T22:00", "2026-10-27T23:00", "2026-10-28T00:00", "2026-10-28T01:00"], "precipitation_probability": [0, 10, 90, 0]}},
        0,
    )
    assert (w.rain_at_hour, w.max_precip_next_2h) == (0, 90)


def test_treats_null_probabilities_as_0_and_no_rain_as_none() -> None:
    w = normalize_forecast(forecast() | {"hourly": {"time": ["2026-10-27T13:00", "2026-10-27T14:00"], "precipitation_probability": [None, None]}}, 0)
    assert (w.rain_at_hour, w.max_precip_next_2h) == (None, 0)


def test_rejects_an_unexpected_shape() -> None:
    with pytest.raises(ValueError):
        normalize_forecast({"current": {}}, 0)
    with pytest.raises(ValueError):
        normalize_forecast(forecast(is_day=True), 0)  # a JSON boolean is not z.number()


def test_parses_place_search_results() -> None:
    # port of "searches places with credentials omitted": the fetch half belongs to the HTTP client
    raw = {"results": [{"name": "London", "admin1": "England", "country": "United Kingdom", "latitude": 51.51, "longitude": -0.13, "timezone": "Europe/London"}]}
    places = parse_places(raw)
    assert (places[0].name, places[0].region, places[0].lat) == ("London", "England", 51.51)
    assert re.search(r"geocoding-api\.open-meteo\.com", GEO_URL("London"))


def test_place_search_fills_missing_fields_and_no_results_is_empty() -> None:
    assert parse_places({}) == []
    p = parse_places({"results": [{"name": "Nowhere", "latitude": 1, "longitude": 2}]})[0]
    assert (p.region, p.country, p.timezone) == ("", "", "auto")
    with pytest.raises(ValueError):
        parse_places({"results": [{"name": "Nowhere", "admin1": None, "latitude": 1, "longitude": 2}]})  # optional, not nullable


def test_cache_json_keeps_the_camel_case_shape_and_round_trips() -> None:
    w = normalize_forecast(forecast(probs=[10, 20, 75, 80, 0, 0]), 1000)
    s = w.to_json_str()
    assert s == (
        '{"tempC":28,"apparentC":30,"code":2,"isDay":true,"rainAtHour":15,"maxPrecipNext1h":20,"maxPrecipNext2h":75,"fetchedAt":1000,"timezone":"Europe/London"}'
    )
    assert WeatherNow.from_json(json.loads(s)) == w
    assert read_weather_json(s) == w


def test_an_unreadable_cache_row_reads_as_none() -> None:
    good = normalize_forecast(forecast(), 0).to_json()
    assert read_weather_json("{bad") is None
    assert read_weather_json(json.dumps(good | {"isDay": 1})) is None
    assert read_weather_json(json.dumps({k: v for k, v in good.items() if k != "rainAtHour"})) is None
    assert read_weather_json(json.dumps(good).replace('"tempC": 28', '"tempC": NaN')) is None
