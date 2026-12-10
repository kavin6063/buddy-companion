"""The buddy's own unprompted small talk: "welcome back" after a break (once per
time band per day) and a cheer for finished tasks (at most one per 2 minutes),
capped and spaced by the chattiness setting; plus the buddy's commands (quiet, wake,
briefing, music mode, mood, weather): instant as slash commands (/shh, /wake…), and the
same commands behind the chat's tools when they're asked for in words. Click reactions
stay in the overlay: they're input timing."""

from __future__ import annotations

import random
import re
import threading
import time
from datetime import datetime
from typing import Any, Literal, get_args

from buddy.apps.companion.briefing import BriefingService
from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.lines.ambient import AMBIENT, CHATTINESS, fresh_memory, read_chattiness, return_context, task_context
from buddy.domain.lines.pick import pick_line
from buddy.domain.lines.schema import LineCtx
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ws.hub import Hub

Verb = Literal["shh", "wake", "briefing", "music", "mood", "weather"]
VERBS: tuple[Verb, ...] = get_args(Verb)
SLASH = re.compile(r"^/([a-z]+)\b\s*(.*)$", re.IGNORECASE)


def parse_slash(line: str) -> tuple[Verb, str] | None:
    """/shh [for …|until …], /wake, /briefing, /music on|off, /mood [1-5], /weather → (verb, argument)."""
    m = SLASH.match(line.strip())
    verb = next((v for v in VERBS if m is not None and m.group(1).lower() == v), None)
    return (verb, m.group(2).strip()) if m is not None and verb is not None else None


class PresenceService:
    def __init__(
        self,
        hub: Hub,
        bus: EventBus,
        config: ConfigRepo,
        nudges: NudgeService,
        dnd: DndService,
        briefing: BriefingService,
        *,
        audio: Any = None,
        weather: Any = None,
        mood: Any = None,
    ) -> None:
        self._audio = audio
        self._weather = weather
        self._mood = mood
        self._hub = hub
        self._config = config
        self._nudges = nudges
        self._dnd = dnd
        self._briefing = briefing
        self._started = time.monotonic()
        self._mem = fresh_memory()
        self._lock = threading.Lock()
        bus.subscribe(self._on_event)

    # ---------- ambient lines ----------

    def _ambient(self, ctx: LineCtx) -> None:
        """An unprompted line: P3, capped and spaced by the chattiness setting."""
        if self._config.get("smalltalk_enabled") == "no" or (time.monotonic() - self._started) * 1000 < AMBIENT.launch_quiet_ms:
            return
        line = pick_line(ctx, {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")})
        if line is None:
            return
        rule = CHATTINESS[read_chattiness(self._config.get("smalltalk_chattiness"))]
        self._nudges.request(
            {
                "text": line.text,
                "mood": "happy",
                "nudge": {"id": f"st-{line.id}-{int(now_ms())}", "kind": "smalltalk", "priority": 3, "cooldownMs": rule.gap_ms, "dailyCap": rule.cap},
            }
        )

    def _on_event(self, e: BuddyEvent) -> None:
        if e.type != "task.completed":
            return
        with self._lock:
            r = task_context(now_ms(), self._mem)
            if r is None:
                return
            ctx, self._mem = r
        self._ambient(ctx)

    def on_return(self, reason: str) -> None:
        """The overlay noticed the user coming back (launch, wake, or input after ≥ 20 min idle)."""
        threading.Thread(target=self._briefing.trigger, daemon=True).start()
        if reason == "launch":
            return
        if self._mood is not None:
            self._mood.maybe_ask()
        with self._lock:
            r = return_context(datetime.now().astimezone(), self._mem, random.random)
            if r is None:
                return
            ctx, self._mem = r
        self._ambient(ctx)

    # ---------- quick commands ----------

    def run_slash(self, text: str) -> tuple[str, bool] | None:
        """(reply, announced by the buddy itself) for a slash command, or None when the text isn't one."""
        cmd = parse_slash(text)
        return self.command(*cmd) if cmd is not None else None

    def command(self, verb: Verb, arg: str = "") -> tuple[str, bool]:
        """Runs one of the buddy's commands: (reply, announced by the buddy itself). The argument is the slash
        command's rest: "for 1 hour" / "until 3pm" / "strict" for shh, "on" / "off" for music, "1"…"5" for mood."""
        if verb == "briefing":
            if self._dnd.mode() is None:
                self._briefing.replay()
            return "Here's your day!", True
        if verb == "music":
            on = arg.lower() != "off"
            if self._audio is not None:
                self._audio.set_manual("on" if on else "off")
            return ("Music mode on. I'll bop along! 🎵" if on else "Music mode off."), False
        if verb == "mood":
            score = int(arg) if arg.isdigit() and 1 <= int(arg) <= 5 else None
            if self._mood is not None and self._dnd.mode() is None:
                if score is None:
                    self._mood.ask_now()
                else:
                    self._mood.answer(score, "command")
            return ("Let me ask you properly." if score is None else "Got it, thank you."), True
        if verb == "weather":
            if self._weather is not None:
                self._weather.say_now()
            return "Checking the sky…", True
        said = "wake up" if verb == "wake" else f"strict shh {arg.removeprefix('strict').strip()}".strip() if arg.startswith("strict") else f"shh {arg}".strip()
        return self._dnd.run_command(said) or ("For how long? Try “/shh for 30 min” or “/shh until 3pm”.", False)
