"""The wave-4 sensing services over an in-memory database, a recording hub, a fake
gatekeeper and monkeypatched macOS readers: what each one pushes to the overlay and
asks the gatekeeper for, and the Mood page / Tier-2 data endpoints' service side."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest

from buddy.apps.companion.nudges import OverlayAttention
from buddy.apps.sensing.audio import AudioService
from buddy.apps.sensing.mood import MoodService
from buddy.apps.sensing.power import PowerService
from buddy.apps.sensing.weather import WeatherService
from buddy.domain.lines.ambient import logical_day_key
from buddy.domain.nudge.types import Nudge, NudgeOutcome
from buddy.errors import UpstreamUnavailable, ValidationFailed
from buddy.events import EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.companion import BriefingRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.occurrences import SqliteOccurrencesRepo
from buddy.infrastructure.db.repositories.tier2 import AudioOverridesRepo, MoodRepo, WeatherCacheRepo
from buddy.infrastructure.system import macos
from tests.apps.companion.test_companion import RecordingHub
from tests.domain.audio.test_classify import PROFILE_AIRPODS, PROFILE_SPEAKERS
from tests.domain.weather import forecast


class FakeNudges:
    """The gatekeeper's surface the sensing services use: requests are recorded and always 'shown'."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.discarded: list[str | None] = []
        self.attention = OverlayAttention()
        self.stale = False
        self.gentle_until_ms: float | None = None
        self.listeners: list[Callable[[Nudge, NudgeOutcome], None]] = []

    def request(self, payload: dict[str, Any], attention: dict[str, Any] | None = None) -> str:
        self.requests.append(payload)
        return "shown"

    def discard(self, *, min_priority: int | None = None, kind: str | None = None) -> None:
        self.discarded.append(kind)

    def overlay(self) -> OverlayAttention:
        return self.attention

    def fresh_overlay(self) -> OverlayAttention | None:
        return None if self.stale else self.attention

    def on_outcome(self, fn: Callable[[Nudge, NudgeOutcome], None]) -> None:
        self.listeners.append(fn)

    def ids(self) -> list[str]:
        return [r["nudge"]["id"] for r in self.requests if "nudge" in r]


class FakeDnd:
    def __init__(self) -> None:
        self.on: str | None = None

    def mode(self) -> str | None:
        return self.on


@pytest.fixture
def hub() -> RecordingHub:
    return RecordingHub()


@pytest.fixture
def nudges() -> FakeNudges:
    return FakeNudges()


@pytest.fixture
def dnd() -> FakeDnd:
    return FakeDnd()


@pytest.fixture
def config(db: Database) -> ConfigRepo:
    return ConfigRepo(db)


# ---------- battery ----------

DISCHARGING = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t{p}%; discharging; 1:00 remaining present: true\n"
ON_AC = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t{p}%; charging; 1:00 remaining present: true\n"


class TestBattery:
    @pytest.fixture
    def power(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd) -> PowerService:
        return PowerService(hub, config, nudges, dnd)  # type: ignore[arg-type]

    def read(self, monkeypatch: pytest.MonkeyPatch, text: str) -> None:
        monkeypatch.setattr(macos, "power_status", lambda: text)

    def test_warns_once_per_level_as_a_p1_sign(self, power: PowerService, nudges: FakeNudges, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, DISCHARGING.format(p=19))
        assert power.tick() is not None
        power.tick()
        assert nudges.ids() == ["bat-20"]
        r = nudges.requests[0]
        assert r["battery"] == 20 and r["batteryCritical"] is False and r["nudge"]["priority"] == 1
        assert power.sign_up

    def test_the_lowest_level_is_critical(self, power: PowerService, nudges: FakeNudges, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, DISCHARGING.format(p=4))
        power.tick()
        assert nudges.requests[-1]["batteryCritical"] is True

    def test_plugging_in_clears_the_sign_and_celebrates(self, power: PowerService, nudges: FakeNudges, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, DISCHARGING.format(p=15))
        power.tick()
        self.read(monkeypatch, ON_AC.format(p=15))
        power.tick()
        assert nudges.discarded == ["battery"] and not power.sign_up
        (event,) = hub.of("battery")
        assert event["event"] == "plugged" and event["line"]

    def test_no_thank_you_line_while_napping(self, power: PowerService, dnd: FakeDnd, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, DISCHARGING.format(p=50))
        power.tick()
        dnd.on = "soft"
        self.read(monkeypatch, ON_AC.format(p=50))
        power.tick()
        assert hub.of("battery") == [{"event": "plugged"}]

    def test_charging_past_80_is_a_soft_p2_note(self, power: PowerService, nudges: FakeNudges, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        for p in (79, 80, 81):
            self.read(monkeypatch, ON_AC.format(p=p))
            power.tick()
        (r,) = nudges.requests
        assert r["charged"] == 80 and r["text"].startswith("Battery's at 80%! ")
        assert r["nudge"]["kind"] == "battery_charged" and r["nudge"]["priority"] == 2
        assert hub.of("battery") == []

    def test_no_charged_note_while_napping_or_switched_off(
        self, power: PowerService, nudges: FakeNudges, dnd: FakeDnd, config: ConfigRepo, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        dnd.on = "soft"
        for p in (79, 80):
            self.read(monkeypatch, ON_AC.format(p=p))
            power.tick()
        dnd.on = None
        config.set("battery_charged_at", "")
        for p in (84, 85):
            self.read(monkeypatch, ON_AC.format(p=p))
            power.tick()
        assert nudges.requests == []

    def test_unplugging_drops_a_queued_charged_note(self, power: PowerService, nudges: FakeNudges, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, ON_AC.format(p=81))
        power.tick()
        self.read(monkeypatch, DISCHARGING.format(p=81))
        power.tick()
        assert nudges.discarded == ["battery_charged"]

    def test_hidden_overlay_gets_a_silent_notification_for_low_levels(
        self, power: PowerService, nudges: FakeNudges, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        nudges.attention = OverlayAttention(visible=False)
        self.read(monkeypatch, DISCHARGING.format(p=9))
        power.tick()
        assert hub.of("notify")[0]["silent"] is True

    def test_switched_off_reads_nothing(self, power: PowerService, config: ConfigRepo, monkeypatch: pytest.MonkeyPatch) -> None:
        config.set("battery_enabled", "no")
        monkeypatch.setattr(macos, "power_status", lambda: pytest.fail("read pmset while off"))
        assert power.tick() == 30.0

    def test_a_desktop_mac_stops_polling(self, power: PowerService, monkeypatch: pytest.MonkeyPatch) -> None:
        self.read(monkeypatch, "Now drawing from 'AC Power'\n")
        # the loop returns on the first None: three readings without a battery
        assert [power.tick() for _ in range(3)][-1] is None


# ---------- headphones and music ----------


class TestAudio:
    @pytest.fixture
    def audio(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> AudioService:
        return AudioService(hub, config, nudges, dnd, AudioOverridesRepo(db))  # type: ignore[arg-type]

    def test_pushes_headphones_when_the_output_changes(self, audio: AudioService, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(macos, "audio_output", lambda: PROFILE_SPEAKERS)
        audio.headphones_tick()
        monkeypatch.setattr(macos, "audio_output", lambda: PROFILE_AIRPODS)
        audio.headphones_tick()
        audio.headphones_tick()
        on = [e for e in hub.of("audio") if e["headphones"]]
        assert on and on[0]["hop"] is True and audio.headphones

    def test_a_correction_overrides_the_guess(self, audio: AudioService, db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(macos, "audio_output", lambda: PROFILE_AIRPODS)
        AudioOverridesRepo(db).set("Sam\u2019s AirPods Pro", "speakers")
        cur = audio.current()
        assert cur["kind"] == "speakers" and cur["override"] == "speakers"

    def test_no_reads_while_hidden_away_or_napping(self, audio: AudioService, nudges: FakeNudges, dnd: FakeDnd, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(macos, "audio_output", lambda: pytest.fail("read audio while it shouldn't"))
        nudges.attention = OverlayAttention(visible=False)
        audio.headphones_tick()
        nudges.attention = OverlayAttention(idle_s=10_000)
        audio.headphones_tick()
        nudges.attention = OverlayAttention()
        dnd.on = "soft"
        audio.headphones_tick()

    def test_manual_music_toggles_and_pushes(self, audio: AudioService, hub: RecordingHub) -> None:
        audio.set_manual("on")
        audio.set_manual("toggle")
        assert hub.of("music") == [{"playing": True, "source": "manual"}, {"playing": False, "source": None}]

    def test_app_detection_is_opt_in(self, audio: AudioService, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(macos, "music_player_state", lambda _a: pytest.fail("asked a music app without opt-in"))
        audio.music_tick()

    def test_a_refused_automation_permission_is_remembered(self, audio: AudioService, config: ConfigRepo, monkeypatch: pytest.MonkeyPatch) -> None:
        config.set("audio_detect_music_apps", "yes")
        monkeypatch.setattr(macos, "music_player_state", lambda a: "denied" if a == "Spotify" else "off")
        audio.music_tick()
        assert "Spotify" in config.get("music_denied")

    def test_detects_playing_spotify(self, audio: AudioService, config: ConfigRepo, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        config.set("audio_detect_music_apps", "yes")
        monkeypatch.setattr(macos, "music_player_state", lambda a: "playing" if a == "Spotify" else "off")
        audio.music_tick()
        assert hub.of("music")[-1] == {"playing": True, "source": "Spotify"}

    def test_offers_detection_once_when_a_player_is_open(self, audio: AudioService, hub: RecordingHub, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(macos, "music_app_running", lambda a: a == "Music")
        audio.offer_tick()
        audio.offer_tick()
        assert hub.of("music.offer") == [{"app": "Music"}]


# ---------- weather ----------


class FakeHttp:
    def __init__(self, body: dict[str, Any] | Exception) -> None:
        self.body = body
        self.calls: list[str] = []

    def get_json(self, url: str) -> Any:
        self.calls.append(url)
        if isinstance(self.body, Exception):
            raise self.body
        return self.body


LOCATION = '{"lat":51.51,"lon":-0.13,"label":"London, England","timezone":"Europe/London"}'


class TestWeather:
    def make(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database, http: FakeHttp) -> WeatherService:
        w = WeatherService(hub, config, nudges, dnd, WeatherCacheRepo(db), http)  # type: ignore[arg-type]
        w.load()
        return w

    def test_no_requests_until_weather_is_on_and_a_city_is_set(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        http = FakeHttp(forecast())
        w = self.make(hub, config, nudges, dnd, db, http)
        w.tick()
        config.set("weather_enabled", "yes")
        w.tick()
        assert http.calls == []
        assert w.state() == {"look": None, "lastError": ""}

    def test_a_rainy_forecast_brings_the_umbrella_caches_and_warns(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        config.set("weather_enabled", "yes")
        config.set("weather_location", LOCATION)
        w = self.make(hub, config, nudges, dnd, db, FakeHttp(forecast(code=63, probs=(90, 90, 90, 90, 90, 90))))
        w.tick()
        look = hub.of("weather")[-1]["look"]
        assert look["hand"] == "umbrella" and look["rainParticles"] is True
        assert WeatherCacheRepo(db).read_json() is not None
        assert any(i.startswith("wx-") for i in nudges.ids())
        # the cache dresses a fresh service before its first refresh
        again = self.make(RecordingHub(), config, FakeNudges(), dnd, db, FakeHttp(UpstreamUnavailable("offline")))
        assert again.briefing_extras()[0].id == "weather"

    def test_rain_coming_later_is_a_p2_heads_up(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        config.set("weather_enabled", "yes")
        config.set("weather_location", LOCATION)
        w = self.make(hub, config, nudges, dnd, db, FakeHttp(forecast(probs=(0, 0, 80, 0, 0, 0))))
        w.tick()
        rain = [r for r in nudges.requests if r["nudge"]["kind"] == "weather"]
        assert rain and rain[0]["nudge"]["priority"] == 2

    def test_a_failed_refresh_reports_the_error(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        config.set("weather_enabled", "yes")
        config.set("weather_location", LOCATION)
        w = self.make(hub, config, nudges, dnd, db, FakeHttp(UpstreamUnavailable("offline")))
        w.tick()
        assert w.state()["lastError"] and w.state()["look"] is None

    def test_forget_location_clears_the_city_and_cache(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        config.set("weather_enabled", "yes")
        config.set("weather_location", LOCATION)
        w = self.make(hub, config, nudges, dnd, db, FakeHttp(forecast()))
        w.tick()
        w.forget_location()
        assert config.get("weather_location") == "" and WeatherCacheRepo(db).read_json() is None

    def test_the_weather_command_explains_when_off(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        w = self.make(hub, config, nudges, dnd, db, FakeHttp(forecast()))
        w.say_now()
        assert "Weather is off" in nudges.requests[-1]["text"]
        dnd.on = "soft"
        w.say_now()
        assert len(nudges.requests) == 1

    def test_previews_every_scenario_without_the_network(self, hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
        http = FakeHttp(forecast())
        w = self.make(hub, config, nudges, dnd, db, http)
        for s in w.scenarios():
            r = w.preview(s["id"])
            assert r is not None and r["text"].startswith("Preview")
        assert w.preview("nope") is None
        assert http.calls == []


# ---------- mood ----------


class TestMood:
    @pytest.fixture
    def mood(self, hub: RecordingHub, bus: EventBus, config: ConfigRepo, nudges: FakeNudges, db: Database) -> MoodService:
        return MoodService(
            hub,
            bus,
            config,
            nudges,  # type: ignore[arg-type]
            MoodRepo(db),
            BriefingRepo(db),
            SqliteOccurrencesRepo(db),
            WeatherCacheRepo(db),
            AudioOverridesRepo(db),
        )

    def test_answering_saves_today_and_replies(self, mood: MoodService, hub: RecordingHub, db: Database) -> None:
        out = mood.answer(5, "prompt")
        assert out["band"] and out["reply"] and hub.of("mood.answer") == [out]
        assert MoodRepo(db).get(mood.overview(30)["todayKey"]) is not None

    def test_a_low_score_switches_gentle_mode_on(self, mood: MoodService, nudges: FakeNudges) -> None:
        out = mood.answer(1, "command")
        assert out["gentleUntil"] is not None and nudges.gentle_until_ms == out["gentleUntil"]

    def test_rejects_scores_outside_1_to_5(self, mood: MoodService) -> None:
        with pytest.raises(ValidationFailed):
            mood.log(9, "panel")

    def test_overview_has_what_the_page_shows(self, mood: MoodService) -> None:
        mood.answer(4, "panel")
        o = mood.overview(30)
        assert o["today"]["score"] == 4 and len(o["points"]) == 1 and o["logs"][0]["score"] == 4
        assert o["insight"]["kind"] and o["insightText"]

    def test_editing_and_deleting_a_day(self, mood: MoodService, db: Database) -> None:
        mood.save_day("2026-10-20", 3, "meh")
        mood.set_note("2026-10-20", "better")
        assert MoodRepo(db).get("2026-10-20").note == "better"  # type: ignore[union-attr]
        mood.delete_day("2026-10-20")
        assert MoodRepo(db).get("2026-10-20") is None

    def test_export_and_wipe(self, mood: MoodService, config: ConfigRepo, db: Database) -> None:
        mood.save_day("2026-10-20", 2, None)
        assert "2026-10-20" in mood.export("csv") and "2026-10-20" in mood.export("md")
        config.set("weather_location", LOCATION)
        AudioOverridesRepo(db).set("Desk speakers", "headphones")
        mood.wipe()
        assert mood.export("csv").count("\n") <= 1
        assert config.get("weather_location") == "" and AudioOverridesRepo(db).all() == {}

    def test_three_skipped_prompts_pause_the_check_in(self, mood: MoodService, nudges: FakeNudges, config: ConfigRepo) -> None:
        (listener,) = nudges.listeners
        for day in ("2026-10-20", "2026-10-21", "2026-10-22"):
            n = Nudge(id=f"mood-{day}", kind="mood", priority=2, payload={})
            listener(n, "shown")
            listener(n, "dismissed")
        assert config.get("mood_paused_until") != ""

    def test_the_daily_prompt_respects_the_switch(self, mood: MoodService, config: ConfigRepo, nudges: FakeNudges) -> None:
        config.set("mood_enabled", "no")
        mood.maybe_ask()
        assert nudges.requests == []

    def test_the_day_key_is_the_logical_day(self, mood: MoodService) -> None:
        from datetime import datetime

        assert mood.overview(7)["todayKey"] == logical_day_key(datetime.now().astimezone())


def test_city_search_and_the_stored_location_serialise(hub: RecordingHub, config: ConfigRepo, nudges: FakeNudges, dnd: FakeDnd, db: Database) -> None:
    body = {"results": [{"name": "London", "admin1": "England", "country": "United Kingdom", "latitude": 51.5072, "longitude": -0.1276, "timezone": "Europe/London"}]}
    w = WeatherService(hub, config, nudges, dnd, WeatherCacheRepo(db), FakeHttp(body))  # type: ignore[arg-type]
    (place,) = w.search("London")
    assert place["label"].startswith("London") and place["lat"] == pytest.approx(51.5072)
    w.set_location(place)
    loc = w.location()
    assert loc is not None and loc["lat"] == 51.51
