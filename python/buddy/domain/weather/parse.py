"""Open-Meteo (PRD Tier 2 §4.3), the pure half: URLs, city search results and the forecast normalised to `WeatherNow`.

Port of the pure parts of src/backend/weather/client.ts; the HTTP calls (10 s timeout, no credentials) live outside the
domain. Validation mirrors the Zod schemas by hand: numbers must be real numbers (a JSON ``true`` is not 1), unknown keys
are ignored, and a bad shape raises ``ValueError``.
"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Final
from urllib.parse import quote

from buddy.domain.weather.codes import js_number


def to_fixed2(x: float) -> str:
    """JavaScript ``x.toFixed(2)``: the exact binary value rounded, ties away from zero (0.125 → "0.13", Python says "0.12")."""
    return str(Decimal(x).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def round2(x: float) -> float:
    """``Number(x.toFixed(2))``: what the TS stores for a chosen city (~1 km)."""
    return float(to_fixed2(x))


def encode_uri_component(s: str) -> str:
    """JavaScript ``encodeURIComponent``: everything but A-Z a-z 0-9 - _ . ! ~ * ' ( ) is percent-encoded as UTF-8."""
    return quote(s, safe="-_.!~*'()")


@dataclass(frozen=True, slots=True)
class Place:
    name: str
    region: str
    country: str
    lat: float
    lon: float
    timezone: str


@dataclass(frozen=True, slots=True)
class WeatherNow:
    temp_c: float
    apparent_c: float
    code: float
    is_day: bool
    rain_at_hour: int | None
    """First local hour (0-23) in the next 3 h with rain probability ≥ 70 %, or None."""
    max_precip_next_1h: float
    max_precip_next_2h: float
    fetched_at: float
    """Epoch ms."""
    timezone: str

    def to_json(self) -> dict[str, Any]:
        """The cached shape, with the TS camelCase keys: the cache row stores it and the webview reads it."""
        return {
            "tempC": _num_out(self.temp_c),
            "apparentC": _num_out(self.apparent_c),
            "code": _num_out(self.code),
            "isDay": self.is_day,
            "rainAtHour": self.rain_at_hour,
            "maxPrecipNext1h": _num_out(self.max_precip_next_1h),
            "maxPrecipNext2h": _num_out(self.max_precip_next_2h),
            "fetchedAt": _num_out(self.fetched_at),
            "timezone": self.timezone,
        }

    def to_json_str(self) -> str:
        """``JSON.stringify(w)``: compact, and integral numbers written without ".0", byte for byte like the webview."""
        return json.dumps(self.to_json(), separators=(",", ":"), ensure_ascii=False)

    @staticmethod
    def from_json(raw: object) -> WeatherNow:
        """The cached shape back (camelCase keys); raises ``ValueError`` on anything else (the TS ``Cached`` schema)."""
        o = _obj(raw, "weather")
        if "rainAtHour" not in o:
            raise ValueError("rainAtHour: required (nullable, not optional)")
        rain = o["rainAtHour"]
        return WeatherNow(
            temp_c=_num(o.get("tempC"), "tempC"),
            apparent_c=_num(o.get("apparentC"), "apparentC"),
            code=_num(o.get("code"), "code"),
            is_day=_bool(o.get("isDay"), "isDay"),
            rain_at_hour=None if rain is None else _int_like(_num(rain, "rainAtHour")),
            max_precip_next_1h=_num(o.get("maxPrecipNext1h"), "maxPrecipNext1h"),
            max_precip_next_2h=_num(o.get("maxPrecipNext2h"), "maxPrecipNext2h"),
            fetched_at=_num(o.get("fetchedAt"), "fetchedAt"),
            timezone=_str(o.get("timezone"), "timezone"),
        )


def read_weather_json(payload: str) -> WeatherNow | None:
    """A cache row's payload, or None when it is unreadable (readWeatherCache's safeParse: never raises)."""
    try:
        return WeatherNow.from_json(_loads(payload))
    except ValueError:
        return None


def GEO_URL(q: str) -> str:  # named like the TS constant the callers know
    return f"https://geocoding-api.open-meteo.com/v1/search?name={encode_uri_component(q)}&count=5&language=en&format=json"


def FORECAST_URL(lat: float, lon: float) -> str:
    return (
        f"https://api.open-meteo.com/v1/forecast?latitude={to_fixed2(lat)}&longitude={to_fixed2(lon)}"
        "&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=precipitation_probability&forecast_hours=6&timezone=auto"
    )


TIMEOUT_MS: Final = 10_000


def parse_places(raw: object) -> list[Place]:
    """A geocoding body as places; a body without ``results`` (no match) is an empty list."""
    o = _obj(raw, "geocoding")
    if "results" not in o:
        return []
    results = o["results"]
    if not isinstance(results, list):
        raise ValueError("geocoding: results must be a list")
    out: list[Place] = []
    for r in results:
        p = _obj(r, "place")
        out.append(
            Place(
                name=_str(p.get("name"), "name"),
                region=_or(_opt_str(p, "admin1"), ""),
                country=_or(_opt_str(p, "country"), ""),
                lat=_num(p.get("latitude"), "latitude"),
                lon=_num(p.get("longitude"), "longitude"),
                timezone=_or(_opt_str(p, "timezone"), "auto"),
            )
        )
    return out


def _hour_of(t: str) -> float:
    """Hour of an API time string ("2026-10-27T16:00") in the location's own time (JS ``Number(t.slice(11, 13))``).

    Junk gives NaN, as in JS, so the entry fails every "hours ahead" comparison and is skipped.
    """
    return js_number(t[11:13])


def normalize_forecast(raw: object, fetched_at: float) -> WeatherNow:
    """Normalises a forecast body. Hourly entries are matched by their time strings, never by index."""
    f = _obj(raw, "forecast")
    tz = _opt_str(f, "timezone")
    cur = _obj(f.get("current"), "current")
    cur_time = _str(cur.get("time"), "current.time")
    temp = _num(cur.get("temperature_2m"), "temperature_2m")
    apparent = _num(cur.get("apparent_temperature"), "apparent_temperature")
    code = _num(cur.get("weather_code"), "weather_code")
    is_day = _num(cur.get("is_day"), "is_day")
    hourly = _obj(f.get("hourly"), "hourly")
    times = hourly.get("time")
    probs = hourly.get("precipitation_probability")
    if not isinstance(times, list) or not isinstance(probs, list):
        raise ValueError("forecast: hourly.time and hourly.precipitation_probability must be lists")
    time_strs = [_str(t, "hourly.time") for t in times]
    prob_vals = [None if p is None else _num(p, "precipitation_probability") for p in probs]

    now_hour = _hour_of(cur_time)
    now_day = cur_time[:10]
    upcoming: list[tuple[float, float, int]] = []  # (hours ahead, probability, local hour)
    for i, t in enumerate(time_strs):
        # a missing (shorter array) or null probability counts as 0, like `?? 0`
        p = prob_vals[i] if i < len(prob_vals) else None
        prob = 0.0 if p is None else p
        h = _hour_of(t)
        ahead = h - now_hour if t[:10] == now_day else h + 24 - now_hour
        if 0 <= ahead <= 3:
            upcoming.append((ahead, prob, int(h)))

    def max_in(hours: int) -> float:
        # `reduce(..., 0)`: never below 0
        return max([0, *(p for a, p, _ in upcoming if a <= hours)])

    rain = next((h for a, p, h in upcoming if a >= 1 and p >= 70), None)
    return WeatherNow(
        temp_c=temp,
        apparent_c=apparent,
        code=code,
        is_day=is_day == 1,
        rain_at_hour=rain,
        max_precip_next_1h=max_in(1),
        max_precip_next_2h=max_in(2),
        fetched_at=fetched_at,
        timezone=_or(tz, "auto"),
    )


# --- hand-written Zod -------------------------------------------------------------------------------------------------


def _loads(s: str) -> object:
    """``JSON.parse``: rejects NaN/Infinity literals that Python's json would accept."""

    def bad_constant(c: str) -> object:
        raise ValueError(f"invalid JSON constant {c}")

    try:
        out: object = json.loads(s, parse_constant=bad_constant)
    except json.JSONDecodeError as e:
        raise ValueError(f"invalid JSON: {e}") from e
    return out


def _obj(v: object, what: str) -> Mapping[str, object]:
    if not isinstance(v, dict):
        raise ValueError(f"{what}: expected an object")
    return v


def _num(v: object, what: str) -> float:
    # bool is an int in Python; Zod's z.number() rejects it, and NaN too
    if isinstance(v, bool) or not isinstance(v, int | float) or (isinstance(v, float) and math.isnan(v)):
        raise ValueError(f"{what}: expected a number")
    return v


def _int_like(v: float) -> int:
    """An hour stored as a JSON number; integral in practice, kept as int for formatting."""
    return int(v) if float(v).is_integer() else math.floor(v)


def _str(v: object, what: str) -> str:
    if not isinstance(v, str):
        raise ValueError(f"{what}: expected a string")
    return v


def _opt_str(o: Mapping[str, object], key: str) -> str | None:
    """Zod ``.optional()``: the key may be absent, but a present value (null included) must be a string."""
    return _str(o[key], key) if key in o else None


def _or(v: str | None, fallback: str) -> str:
    """JavaScript ``??``: only a missing value falls back ("" is kept)."""
    return fallback if v is None else v


def _bool(v: object, what: str) -> bool:
    if not isinstance(v, bool):
        raise ValueError(f"{what}: expected a boolean")
    return v


def _num_out(v: float) -> float:
    """Integral floats as ints, so ``json.dumps`` writes 28 like JSON.stringify, not 28.0."""
    return int(v) if isinstance(v, float) and v.is_integer() else v
