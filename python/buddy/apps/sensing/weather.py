"""Weather Reaction: cache-first refreshes with backoff, what to wear (with hysteresis
and dwell), one small-talk line per new item a day, one rain heads-up, the `weather`
command, the briefing clause and the Settings search/preview. Zero requests unless
weather is on and a city is set. Ported from overlay/useWeather.ts, weather/store.ts
and useWeatherPreview.ts; the overlay only wears what this pushes (`weather`)."""

from __future__ import annotations

import asyncio
import contextlib
import time
from dataclasses import asdict
from datetime import datetime
from typing import Any

from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.briefing.compose import BriefingExtra
from buddy.domain.lines.ambient import logical_day_key
from buddy.domain.lines.pick import pick_line
from buddy.domain.weather.look import LookState, equipped_context, fresh_look, next_look, thresholds
from buddy.domain.weather.parse import FORECAST_URL, GEO_URL, WeatherNow, normalize_forecast, parse_places, read_weather_json
from buddy.domain.weather.refresh import RefreshState, due_on_resume, fresh_refresh, is_stale, on_failure, on_success, refresh_ms
from buddy.domain.weather.scenarios import SCENARIOS, is_scenario_id, scenario_look, scenario_weather
from buddy.domain.weather.text import briefing_clause, location_json, place_label, rain_soon_text, read_location, weather_sentence
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.tier2 import WeatherCacheRepo
from buddy.infrastructure.weather_http import OpenMeteo
from buddy.infrastructure.ws.hub import Hub
from buddy.log import log

TICK_S = 30.0
# A gap between ticks longer than this means the Mac slept: refresh if the cache is old.
RESUME_GAP_S = 120.0
RAIN_COOLDOWN_MS = 3 * 3_600_000
RAIN_TTL_MS = 90 * 60_000


class WeatherService:
    def __init__(self, hub: Hub, config: ConfigRepo, nudges: NudgeService, dnd: DndService, cache: WeatherCacheRepo, http: OpenMeteo) -> None:
        self._hub = hub
        self._config = config
        self._nudges = nudges
        self._dnd = dnd
        self._cache = cache
        self._http = http
        # the cache is read in load(): the container is built before migrations run
        self._refresh: RefreshState = fresh_refresh(None)
        self._look: LookState = fresh_look()
        self._said: tuple[str, set[str]] = ("", set())
        self._last_tick = time.monotonic()
        self._pushed: dict[str, Any] | None = None
        self._wake = asyncio.Event()

    def _cfg(self) -> dict[str, str]:
        keys = (
            "weather_enabled",
            "weather_location",
            "weather_units",
            "weather_climate",
            "weather_cold_c",
            "weather_hot_c",
            "weather_rain_nudge",
            "weather_refresh_min",
            "weather_briefing_line",
            "user_name",
            "buddy_name",
        )
        return {k: self._config.get(k) for k in keys}

    def _on(self, cfg: dict[str, str]) -> bool:
        return cfg["weather_enabled"] == "yes" and read_location(cfg["weather_location"]) is not None

    # ---------- what the overlay sees ----------

    def state(self) -> dict[str, Any]:
        look = self._look.look
        has_look = self._on(self._cfg()) and self._refresh.last is not None and not is_stale(self._refresh.last, now_ms())
        return {"look": look.to_json() if has_look else None, "lastError": self._refresh.last_error}

    def _push(self) -> None:
        s = self.state()
        if s != self._pushed:
            self._pushed = s
            self._hub.post("weather", s)

    # ---------- the tick ----------

    def _apply(self, w: WeatherNow | None, cfg: dict[str, str]) -> None:
        now = now_ms()
        if w is None or is_stale(w, now):
            self._look = fresh_look()
            self._push()
            return
        prev = self._look.look
        self._look = next_look(w, thresholds(cfg), self._look, now)
        self._push()
        # one small-talk line per item per day when something new is worn
        ctx = equipped_context(prev, self._look.look)
        day = logical_day_key(datetime.now().astimezone())
        if self._said[0] != day:
            self._said = (day, set())
        if ctx is not None and ctx not in self._said[1]:
            self._said[1].add(ctx)
            line = pick_line(ctx, {"name": cfg["user_name"], "buddy": cfg["buddy_name"]})
            if line is not None:
                self._nudges.request({"text": line.text, "mood": "happy", "nudge": {"id": f"wx-{ctx}-{day}", "kind": "smalltalk", "priority": 3}})
        # the rain heads-up: once per rain hour, at most twice a day
        text = rain_soon_text(w, cfg["user_name"]) if cfg["weather_rain_nudge"] != "no" else None
        if text and w.rain_at_hour is not None:
            self._nudges.request(
                {
                    "text": text,
                    "mood": "curious",
                    "nudge": {
                        "id": f"rain-{day}-{w.rain_at_hour}",
                        "kind": "weather",
                        "priority": 2,
                        "cooldownMs": RAIN_COOLDOWN_MS,
                        "dailyCap": 2,
                        "expiresAt": now + RAIN_TTL_MS,
                    },
                }
            )

    def _fetch(self, cfg: dict[str, str]) -> None:
        loc = read_location(cfg["weather_location"])
        if loc is None:
            return
        now = now_ms()
        try:
            w = normalize_forecast(self._http.get_json(FORECAST_URL(loc.lat, loc.lon)), now)
        except Exception as e:
            self._refresh = on_failure(self._refresh, str(e), now)
            log("server", level="warn", where="weather", error=str(e))
            self._apply(self._refresh.last, cfg)
            return
        self._refresh = on_success(w, now, refresh_ms(cfg["weather_refresh_min"]))
        self._cache.write_json(w.fetched_at, w.to_json())
        self._apply(w, cfg)

    def tick(self) -> None:
        mono = time.monotonic()
        gap = mono - self._last_tick
        self._last_tick = mono
        cfg = self._cfg()
        if not self._on(cfg):
            self._look = fresh_look()
            self._push()
            return
        now = now_ms()
        resumed = gap > RESUME_GAP_S and due_on_resume(self._refresh, now, refresh_ms(cfg["weather_refresh_min"]))
        if resumed or now >= self._refresh.next_at:
            self._fetch(cfg)
        else:
            self._apply(self._refresh.last, cfg)  # stale check and dwell timers still run

    def refresh_now(self) -> None:
        """A weather_* setting changed: refresh on the next turn of the loop, right away."""
        self._refresh = RefreshState(self._refresh.last, self._refresh.failures, self._refresh.last_error, 0)
        self._wake.set()

    def load(self) -> None:
        """Cache-first: the last forecast, so the buddy is dressed before the first refresh."""
        payload = self._cache.read_json()
        cached = read_weather_json(_dumps(payload)) if payload else None
        self._refresh = fresh_refresh(cached)

    async def run_forever(self) -> None:
        await asyncio.to_thread(self.load)
        while True:
            try:
                await asyncio.to_thread(self.tick)
            except Exception as e:
                log("server", level="error", where="weather", error=repr(e))
            self._wake.clear()
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), timeout=TICK_S)

    # ---------- commands, briefing, settings ----------

    def say_now(self) -> None:
        """ "weather" typed or /weather: current conditions, reactive (never while napping)."""
        if self._dnd.mode() is not None:
            return
        cfg = self._cfg()
        w = self._refresh.last
        if cfg["weather_enabled"] != "yes":
            text = "Weather is off. Turn it on in Settings → Weather and pick your city."
        elif w is None or is_stale(w, now_ms()):
            text = "I can't reach the weather right now."
        else:
            text = weather_sentence(w, cfg["weather_units"], cfg["user_name"])
        self._nudges.request({"text": text, "mood": "talk"})

    def briefing_extras(self) -> list[BriefingExtra]:
        """The briefing's weather clause, from the cache, when weather is on, fresh, and the setting allows it."""
        cfg = self._cfg()
        w = self._refresh.last
        if not self._on(cfg) or cfg["weather_briefing_line"] == "no" or w is None or is_stale(w, now_ms()):
            return []
        clause = briefing_clause(w, cfg["weather_units"])
        return [BriefingExtra(id="weather", order=20, text=clause.text, detail=clause.detail)]

    def search(self, query: str) -> list[dict[str, Any]]:
        places = parse_places(self._http.get_json(GEO_URL(query)))
        return [{**asdict(p), "label": place_label(p)} for p in places]

    def set_location(self, place: dict[str, Any]) -> None:
        from buddy.domain.weather.parse import Place

        p = Place(
            name=str(place["name"]),
            region=str(place.get("region") or ""),
            country=str(place.get("country") or ""),
            lat=float(place["lat"]),
            lon=float(place["lon"]),
            timezone=str(place.get("timezone") or ""),
        )
        self._config.set("weather_location", location_json(p))
        self.refresh_now()

    def forget_location(self) -> None:
        """Clears the city and the cache; requests stop once there's no location."""
        self._config.set("weather_location", "")
        self._cache.clear()
        self._refresh = fresh_refresh(None)
        self._look = fresh_look()
        self._push()

    def location(self) -> dict[str, Any] | None:
        loc = read_location(self._config.get("weather_location"))
        return asdict(loc) if loc is not None else None

    def thresholds_for(self, climate: str, cold: str, hot: str) -> dict[str, float]:
        t = thresholds({"weather_climate": climate, "weather_cold_c": cold, "weather_hot_c": hot})
        return {"cold_c": t.cold_c, "hot_c": t.hot_c}

    @staticmethod
    def scenarios() -> list[dict[str, str]]:
        return [{"id": s.id, "label": s.label, "expect": s.expect} for s in SCENARIOS]

    def preview(self, scenario: str) -> dict[str, Any] | None:
        """Settings → Weather → Preview: the look and the line for a sample forecast, touching nothing real."""
        if not is_scenario_id(scenario):
            return None
        cfg = self._cfg()
        t = thresholds(cfg)
        w = scenario_weather(scenario, t, now_ms())
        label = next((s.label for s in SCENARIOS if s.id == scenario), scenario)
        heads = rain_soon_text(w, cfg["user_name"])
        clause = briefing_clause(w, cfg["weather_units"])
        said = heads if heads is not None else weather_sentence(w, cfg["weather_units"], cfg["user_name"])
        return {"look": scenario_look(w, t).to_json(), "text": f"Preview · {label}: {said} (Briefing: “{clause.text}”)"}


def _dumps(payload: dict[str, Any]) -> str:
    import json

    return json.dumps(payload)
