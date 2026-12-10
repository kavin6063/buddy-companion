"""Headphones and music. Headphones: polls the default output and tells the overlay to
equip the headset when one is the output (2-read debounce, slower after a slow read,
only while the overlay is on screen, awake and in use). Music: asks Spotify/Music
whether they're playing when the user opted in, or follows manual "music on"; and
offers detection, at most once a week, when one of those apps is open.
Ported from overlay/useAudio.ts, useMusic.ts and useMusicOffer.ts."""

from __future__ import annotations

import asyncio
import contextlib
import json
import random
import time
from typing import Any

from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.audio.classify import AUDIO_POLL, Output, OutputState, classify, fresh_output, is_output, next_audio_interval, output_step, parse_audio_profile
from buddy.domain.audio.music import (
    MUSIC_APPS,
    MusicApp,
    MusicState,
    PlayerRead,
    SpeechKind,
    SpeechMemory,
    askable,
    fresh_music,
    fresh_speech,
    is_music_app,
    is_player_read,
    may_speak,
    music_poll_ms,
    music_step,
    set_manual,
    should_offer_detection,
)
from buddy.domain.lines.pick import pick_line
from buddy.domain.lines.schema import LineCtx
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.tier2 import AudioOverridesRepo
from buddy.infrastructure.system import macos
from buddy.infrastructure.ws.hub import Hub
from buddy.log import log

OFFER_CHECK_S = 60.0
OFFER_FIRST_S = 20.0
MUSIC_IDLE_POLL_S = 15.0


class AudioService:
    def __init__(self, hub: Hub, config: ConfigRepo, nudges: NudgeService, dnd: DndService, overrides: AudioOverridesRepo) -> None:
        self._hub = hub
        self._config = config
        self._nudges = nudges
        self._dnd = dnd
        self._overrides = overrides
        self._output: OutputState = fresh_output()
        self._interval_ms: float = AUDIO_POLL.normal_ms
        self._speech: SpeechMemory = fresh_speech()
        self._music: MusicState = fresh_music()
        self._was_playing = False
        self.headphones = False
        self.device = ""
        self._wake = asyncio.Event()

    def _vars(self) -> dict[str, str]:
        return {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}

    def _overrides_map(self) -> dict[str, Output]:
        return {name: kind for name, kind in self._overrides.all().items() if is_output(kind)}

    def _line(self, kind: SpeechKind, ctx: LineCtx) -> None:
        """The rare small-talk line when headphones go on or music starts (P3, through the gatekeeper)."""
        say = may_speak(kind, self._speech, now_ms(), random.random)
        self._speech = say.mem
        if not say.ok or self._config.get("audio_speech_lines") == "no":
            return
        line = pick_line(ctx, self._vars())
        if line is not None:
            self._nudges.request({"text": line.text, "mood": "happy", "nudge": {"id": f"{kind}-{int(now_ms())}", "kind": "smalltalk", "priority": 3}})

    # ---------- headphones ----------

    def current(self) -> dict[str, Any]:
        """What Settings → Audio shows: the output right now, how it's classified, and any correction."""
        dev = parse_audio_profile(macos.audio_output())
        if dev is None:
            return {"device": None}
        overrides = self._overrides_map()
        return {"device": dev.as_dict(), "kind": classify(dev, overrides), "override": overrides.get(dev.name, "auto")}

    def headphones_tick(self) -> float:
        """One read when it makes sense; returns the next delay in seconds."""
        if self._config.get("audio_headphones_visual") == "no":
            if self.headphones:
                self.headphones = False
                self._hub.post("audio", {"headphones": False, "device": self.device})
            self._output = fresh_output()
            return AUDIO_POLL.normal_ms / 1000
        o = self._nudges.overlay()
        if not o.visible or self._dnd.mode() is not None or o.idle_s >= AUDIO_POLL.idle_limit_s:
            return self._interval_ms / 1000
        t0 = time.monotonic()
        raw = macos.audio_output()
        self._interval_ms = next_audio_interval(self._interval_ms, (time.monotonic() - t0) * 1000)
        dev = parse_audio_profile(raw)
        if dev is not None:
            r = output_step(self._output, classify(dev, self._overrides_map()), dev.name)
            self._output = r.state
            self.device = dev.name
            if r.changed:
                on = r.state.current == "headphones"
                self.headphones = on
                self._hub.post("audio", {"headphones": on, "device": dev.name, "hop": on and not r.first})
                if on and not r.first:
                    self._line("headphones", "headphones.on")
        return self._interval_ms / 1000

    def recheck(self) -> None:
        """A device correction changed in Settings: read again now."""
        self._output = fresh_output()
        self._wake.set()

    # ---------- music ----------

    def set_manual(self, request: str) -> None:
        """ "music on|off|toggle" from the command bar, chat or tray."""
        on = (not self._music.playing) if request == "toggle" else request == "on"
        self._music = set_manual(self._music, on, now_ms())
        self._after_music_change()

    def _after_music_change(self) -> None:
        playing = self._music.playing and self._config.get("audio_music_visual") != "no"
        self._hub.post("music", {"playing": playing, "source": self._music.source})
        if playing and not self._was_playing:
            self._line("music", "music.start")
        self._was_playing = playing

    def music_tick(self) -> float:
        """The app poll, only when the user opted in (no AppleScript, no prompt otherwise)."""
        enabled = self._config.get("audio_detect_music_apps") == "yes" and self._config.get("audio_music_visual") != "no"
        s = self._music
        if not s.denied:
            try:
                denied = json.loads(self._config.get("music_denied") or "[]")
            except ValueError:
                denied = []
            s = s.with_denied(tuple(a for a in denied if is_music_app(a)))
        reads: dict[MusicApp, PlayerRead] = {}
        for app in askable(s, enabled):
            read = macos.music_player_state(app)
            reads[app] = read if is_player_read(read) else "error"
        nxt = music_step(s, reads, now_ms())
        if len(nxt.denied) != len(s.denied):
            self._config.set("music_denied", json.dumps(list(nxt.denied)))
        changed = nxt.playing != self._music.playing or nxt.source != self._music.source
        self._music = nxt
        if changed:
            self._after_music_change()
        return music_poll_ms(nxt) / 1000 if enabled else MUSIC_IDLE_POLL_S

    def offer_tick(self) -> None:
        """Music detection is opt-in (macOS Automation permission). When it's off and Spotify or Music is open, offer once a week."""
        if self._dnd.mode() is not None or self._config.get("audio_music_visual") == "no":
            return
        app = next((a for a in MUSIC_APPS if macos.music_app_running(a)), None)
        raw = self._config.get("music_offer_at")
        offered_at = float(raw) if raw else None
        if not should_offer_detection(enabled=self._config.get("audio_detect_music_apps") == "yes", app_running=app is not None, offered_at=offered_at, now=now_ms()):
            return
        self._config.set("music_offer_at", str(int(now_ms())))
        self._hub.post("music.offer", {"app": app})

    # ---------- loops ----------

    async def _loop(self, name: str, step: Any) -> None:
        while True:
            try:
                delay = await asyncio.to_thread(step)
            except Exception as e:
                log("server", level="error", where=name, error=repr(e))
                delay = 30.0
            if name == "headphones":
                self._wake.clear()
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._wake.wait(), timeout=delay)
            else:
                await asyncio.sleep(delay)

    async def _offer_loop(self) -> None:
        await asyncio.sleep(OFFER_FIRST_S)
        while True:
            try:
                await asyncio.to_thread(self.offer_tick)
            except Exception as e:
                log("server", level="error", where="music-offer", error=repr(e))
            await asyncio.sleep(OFFER_CHECK_S)

    async def run_forever(self) -> None:
        await asyncio.gather(self._loop("headphones", self.headphones_tick), self._loop("music", self.music_tick), self._offer_loop())
