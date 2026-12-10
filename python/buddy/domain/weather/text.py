"""The chosen city and the sentences the buddy says about the weather. Port of the pure parts of src/backend/weather/store.ts.

The TS asked ``Intl`` whether the Mac uses a 12-hour clock; here the caller passes ``hour12`` (default True, the TS
fallback). Hours in these sentences are the location's own hours from the API, never the Mac's clock.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import NamedTuple, TypeGuard

from buddy.domain.weather.codes import condition_label, fmt_hour, is_rain, to_display_temp
from buddy.domain.weather.parse import Place, WeatherNow, round2


@dataclass(frozen=True, slots=True)
class Location:
    """The stored city (config ``weather_location``): coordinates already rounded to ~1 km."""

    lat: float
    lon: float
    label: str
    timezone: str


def read_location(raw: str) -> Location | None:
    """The stored location, or None for "", bad JSON or a wrong shape (never raises: the setting is user-editable)."""
    if not raw:
        return None
    try:
        o = json.loads(raw, parse_constant=_reject)
    except ValueError:  # JSONDecodeError and the NaN/Infinity literals JSON.parse refuses
        return None
    if not isinstance(o, dict):
        return None
    lat, lon, label, tz = o.get("lat"), o.get("lon"), o.get("label"), o.get("timezone")
    if not (_is_num(lat) and _is_num(lon) and isinstance(label, str) and isinstance(tz, str)):
        return None
    return Location(lat=lat, lon=lon, label=label, timezone=tz)


def place_label(p: Place) -> str:
    """ "London, England, United Kingdom", skipping empty parts."""
    return ", ".join(s for s in (p.name, p.region, p.country) if s)


def location_json(p: Place) -> str:
    """The ``weather_location`` value for a chosen place, as the TS ``JSON.stringify`` wrote it (coords to 2 decimals)."""
    lat, lon = round2(p.lat), round2(p.lon)
    return json.dumps({"lat": _num_out(lat), "lon": _num_out(lon), "label": place_label(p), "timezone": p.timezone}, separators=(",", ":"), ensure_ascii=False)


def _rain_clause(w: WeatherNow, hour12: bool) -> str:
    """ "Rain likely around 4 pm." when rain is coming (not while it already rains), else ""."""
    if is_rain(w.code) or w.rain_at_hour is None:
        return ""
    return f"Rain likely around {fmt_hour(w.rain_at_hour, hour12)}."


def weather_sentence(w: WeatherNow, units: str, user_name: str, hour12: bool = True) -> str:
    """ "28° and partly cloudy, Sam. Rain likely around 4 pm." (the `weather` command)."""
    who = f", {user_name}" if user_name else ""
    rain = _rain_clause(w, hour12)
    return f"{to_display_temp(w.temp_c, units)} and {condition_label(w.code)}{who}.{' ' + rain if rain else ''}"


class BriefingClause(NamedTuple):
    text: str
    detail: str


def briefing_clause(w: WeatherNow, units: str, hour12: bool = True) -> BriefingClause:
    """The briefing clause: the rain heads-up when rain is coming, otherwise "28°, partly cloudy."; plus a longer detail line."""
    rain = _rain_clause(w, hour12)
    text = rain or f"{to_display_temp(w.temp_c, units)}, {condition_label(w.code)}."
    detail = f"Weather: {to_display_temp(w.temp_c, units)} (feels like {to_display_temp(w.apparent_c, units)}), {condition_label(w.code)}.{' ' + rain if rain else ''}"
    return BriefingClause(text=text, detail=detail)


def rain_soon_text(w: WeatherNow, name: str, hour12: bool = True) -> str | None:
    """The rain heads-up ("Rain expected around 4 pm, Sam. Umbrella?"); None once it already rains or none is due."""
    if is_rain(w.code) or w.rain_at_hour is None:
        return None
    return f"Rain expected around {fmt_hour(w.rain_at_hour, hour12)}{', ' + name if name else ''}. Umbrella?"


def _reject(c: str) -> object:
    raise ValueError(f"invalid JSON constant {c}")


def _is_num(v: object) -> TypeGuard[float]:
    """Zod's z.number(): a real number, not a bool (an int in Python), not NaN."""
    return isinstance(v, int | float) and not isinstance(v, bool) and v == v


def _num_out(v: float) -> float:
    return int(v) if v.is_integer() else v
