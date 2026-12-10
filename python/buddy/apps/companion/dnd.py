"""Do Not Disturb: the one owner of the state. Every change is saved to config
`dnd_state`, logged to dnd_log and pushed to the windows (`dnd`), which draw the
nap and the tray badge. Turning it on clears waiting chatter; turning it off lets
queued important items back out one at a time. Ported from dnd/store.ts."""

from __future__ import annotations

import threading
from typing import Any, Literal

from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.dnd.parse import parse_dnd_command
from buddy.domain.dnd.state import DndState, describe_until, is_expired, read_dnd_state
from buddy.domain.lines.pick import line_text
from buddy.domain.nudge.types import DndMode
from buddy.infrastructure.db.repositories.companion import DndLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ws.hub import Hub

Announce = Literal["enter", "exit", "already"] | None


def _read_mode(v: str) -> DndMode:
    return "strict" if v == "strict" else "soft"


class DndService:
    def __init__(self, hub: Hub, config: ConfigRepo, log: DndLogRepo, nudges: NudgeService) -> None:
        self._hub = hub
        self._config = config
        self._log = log
        self._nudges = nudges
        self._lock = threading.RLock()
        nudges.bind_dnd(self.mode)

    def _vars(self) -> dict[str, str]:
        return {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}

    def _line_for(self, announce: Announce, until: float | None, now: float) -> str:
        if announce is None:
            return ""
        if announce == "exit":
            return line_text("dnd.exit", self._vars(), "I'm up!")
        if announce == "already":
            return line_text("dnd.already", self._vars(), "Already napping.")
        when = describe_until(until, now)
        return f"Okay, shh {when}. 🌙" if when else line_text("dnd.enter", self._vars(), "Okay, shh.")

    def _publish(self, state: DndState | None, announce: Announce, now: float, was_on: bool) -> dict[str, Any]:
        self._config.set("dnd_state", state.to_json() if state else "")
        change = {"state": state.as_dict() if state else None, "announce": announce, "line": self._line_for(announce, state.until if state else None, now)}
        if state is not None and not was_on:
            self._nudges.discard(min_priority=2)
        if state is None and was_on:
            # queued important items come back one at a time once it's awake
            threading.Timer(1.5, self._nudges.flush).start()
        self._hub.post("dnd", change)
        return change

    # ---------- reads ----------

    def load(self, now: float | None = None) -> DndState | None:
        """The saved state; a timed DND that ran out while the app was closed is cleared silently."""
        now = now if now is not None else now_ms()
        with self._lock:
            s = read_dnd_state(self._config.get("dnd_state"))
            if s is not None and is_expired(s, now):
                self._config.set("dnd_state", "")
                self._log.end(now, "expiry")
                self._hub.post("dnd", {"state": None, "announce": None, "line": ""})
                return None
            return s

    def mode(self) -> DndMode | None:
        s = read_dnd_state(self._config.get("dnd_state"))
        return s.mode if s is not None else None

    # ---------- changes ----------

    def start(self, mode: DndMode, until: float | None, source: str, now: float | None = None) -> dict[str, Any]:
        """Turns DND on (or updates its mode/expiry when already on)."""
        now = now if now is not None else now_ms()
        with self._lock:
            cur = self.load(now)
            announce: Announce = None if source == "schedule" else (("already" if source == "command" else None) if cur else "enter")
            if cur is not None:
                return self._publish(cur.with_(mode=mode, until=until), announce, now, was_on=True)
            self._log.start(now, mode, source)
            return self._publish(DndState(mode=mode, started_at=now, until=until, source=source), announce, now, was_on=False)  # type: ignore[arg-type]

    def end(self, ended_by: str, now: float | None = None) -> dict[str, Any] | None:
        """Ends DND; says hello again unless it was the schedule. No-op when already awake."""
        now = now if now is not None else now_ms()
        with self._lock:
            cur = read_dnd_state(self._config.get("dnd_state"))
            if cur is None:
                return None
            self._log.end(now, ended_by)
            return self._publish(None, None if cur.source == "schedule" else "exit", now, was_on=True)

    def toggle(self, source: str, now: float | None = None) -> dict[str, Any] | None:
        now = now if now is not None else now_ms()
        if self.load(now) is not None:
            return self.end(source, now)
        return self.start(_read_mode(self._config.get("dnd_default_mode")), None, source, now)

    def preset(self, preset: str, now: float | None = None) -> dict[str, Any]:
        """Tray presets: 30 / 60 minutes or until tomorrow (the end of the logical day)."""
        from buddy.domain.dnd.parse import end_of_logical_day_ms

        now = now if now is not None else now_ms()
        until = end_of_logical_day_ms(now) if preset == "tomorrow" else now + int(preset) * 60_000
        return self.start(_read_mode(self._config.get("dnd_default_mode")), until, "tray", now)

    def run_command(self, text: str) -> tuple[str, bool] | None:
        """A typed "shh …" / "wake up": (reply, announced by the buddy itself), or None when it isn't one."""
        from datetime import datetime

        now = now_ms()
        cmd = parse_dnd_command(text, datetime.fromtimestamp(now / 1000).astimezone(), _read_mode(self._config.get("dnd_default_mode")))
        if cmd is None:
            return None
        if cmd.type == "clarify":
            return "For how long? Try “shh for 30 min” or “shh until 3pm”.", False
        if cmd.type == "off":
            change = self.end("command", now)
            return (str(change["line"]), True) if change else ("I'm already awake!", False)
        change = self.start(cmd.mode, cmd.until, "command", now)
        return str(change["line"]), True

    def check_expiry(self) -> None:
        """Timed DND ends by itself (checking wall time also covers the Mac sleeping through it)."""
        now = now_ms()
        s = read_dnd_state(self._config.get("dnd_state"))
        if s is not None and is_expired(s, now):
            self.end("expiry", now)
