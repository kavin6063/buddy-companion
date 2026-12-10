"""What the weather makes the buddy wear (PRD Tier 2 §4.6). Port of src/backend/weather/look.ts.

Umbrella, scarf and sunglasses each switch on at one threshold and off at a looser one (hysteresis), and a slot changes
at most once per 20 minutes, so a forecast flickering around a threshold never flickers the buddy. Pure.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Final, Literal, TypeGuard

from buddy.domain.weather.codes import is_rain, is_snow, js_number
from buddy.domain.weather.parse import WeatherNow

Slot = Literal["hand", "neck", "face"]
Climate = Literal["tropical", "temperate", "cold"]
SmallTalkContext = Literal["rain", "cold", "hot"]

DWELL_MS: Final = 20 * 60_000
SLOTS: Final[tuple[Slot, ...]] = ("hand", "neck", "face")


@dataclass(frozen=True, slots=True)
class Thresholds:
    cold_c: float
    hot_c: float


CLIMATES: Final[dict[Climate, Thresholds]] = {
    "tropical": Thresholds(cold_c=22, hot_c=36),
    "temperate": Thresholds(cold_c=12, hot_c=30),
    "cold": Thresholds(cold_c=0, hot_c=25),
}


@dataclass(frozen=True, slots=True)
class WeatherLook:
    """What is worn; None means the slot is empty (an absent key in the TS)."""

    hand: Literal["umbrella"] | None = None
    neck: Literal["scarf"] | None = None
    face: Literal["sunglasses"] | None = None
    rain_particles: bool = False

    def to_json(self) -> dict[str, object]:
        """The TS shape: empty slots left out, camelCase keys (what the overlay expects)."""
        out: dict[str, object] = {}
        if self.hand is not None:
            out["hand"] = self.hand
        if self.neck is not None:
            out["neck"] = self.neck
        if self.face is not None:
            out["face"] = self.face
        out["rainParticles"] = self.rain_particles
        return out


@dataclass(frozen=True, slots=True)
class ChangedAt:
    """When each slot last changed (epoch ms); -inf means never, so the first change is never held back."""

    hand: float = -math.inf
    neck: float = -math.inf
    face: float = -math.inf


@dataclass(frozen=True, slots=True)
class LookState:
    look: WeatherLook = field(default_factory=WeatherLook)
    changed_at: ChangedAt = field(default_factory=ChangedAt)


def fresh_look() -> LookState:
    return LookState()


def thresholds(cfg: Mapping[str, str]) -> Thresholds:
    """Thresholds from the config strings (weather_climate, weather_cold_c, weather_hot_c).

    A preset fills them in, "custom" (or anything else) reads the numbers. Cold must stay below hot, otherwise the
    temperate preset is used rather than a buddy that wears a scarf and sunglasses at once.
    """
    climate = cfg.get("weather_climate", "")
    if _is_climate(climate):
        preset = CLIMATES[climate]
        cold_c, hot_c = preset.cold_c, preset.hot_c
    else:
        # JS Number(undefined) is NaN, so a missing key falls back like junk does
        cold_c = js_number(cfg["weather_cold_c"]) if "weather_cold_c" in cfg else math.nan
        hot_c = js_number(cfg["weather_hot_c"]) if "weather_hot_c" in cfg else math.nan
    if not math.isfinite(cold_c) or not math.isfinite(hot_c) or cold_c >= hot_c:
        return CLIMATES["temperate"]
    return Thresholds(cold_c=cold_c, hot_c=hot_c)


def _is_climate(v: str) -> TypeGuard[Climate]:
    return v in CLIMATES


def next_look(w: WeatherNow, cfg: Thresholds, st: LookState, now: float) -> LookState:
    had = st.look
    # umbrella: rain now or likely within the hour; keep while raining or still plausible (band 30..60 %)
    if had.hand == "umbrella":
        umbrella = is_rain(w.code) or w.max_precip_next_2h >= 30
    else:
        umbrella = is_rain(w.code) or w.max_precip_next_1h >= 60
    # scarf: cold or snowing; release only when clearly warmer (+2 °C)
    if had.neck == "scarf":
        scarf = is_snow(w.code) or w.apparent_c <= cfg.cold_c + 2
    else:
        scarf = is_snow(w.code) or w.apparent_c <= cfg.cold_c
    # sunglasses: hot, daytime, mostly clear; release at -2 °C, at night or under a full overcast
    if had.face == "sunglasses":
        shades = w.is_day and w.code <= 3 and w.apparent_c >= cfg.hot_c - 2
    else:
        shades = w.is_day and w.code <= 2 and w.apparent_c >= cfg.hot_c

    look = replace(had, rain_particles=is_rain(w.code))
    changed = st.changed_at
    want: dict[Slot, bool] = {"hand": umbrella, "neck": scarf, "face": shades}
    for slot in SLOTS:
        has = getattr(had, slot) is not None
        if want[slot] == has or now - getattr(st.changed_at, slot) < DWELL_MS:
            continue
        changed = replace(changed, **{slot: now})
        if slot == "hand":
            look = replace(look, hand="umbrella" if umbrella else None)
        elif slot == "neck":
            look = replace(look, neck="scarf" if scarf else None)
        else:
            look = replace(look, face="sunglasses" if shades else None)
    return LookState(look=look, changed_at=changed)


def equipped_context(prev: WeatherLook, next_: WeatherLook) -> SmallTalkContext | None:
    """Which small-talk context a newly worn item earns ("rain", "cold", "hot"); None when nothing new."""
    if prev.hand is None and next_.hand is not None:
        return "rain"
    if prev.neck is None and next_.neck is not None:
        return "cold"
    if prev.face is None and next_.face is not None:
        return "hot"
    return None
