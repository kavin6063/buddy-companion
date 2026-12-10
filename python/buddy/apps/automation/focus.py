"""Focus / pomodoro sessions: start (ending any running one), end, and the expiry check
the loop runs. Each change is published (`focus.started` / `focus.ended`) for recipes and
the buddy's mood. Port of src/backend/automation/focus.ts."""

from __future__ import annotations

import asyncio
import math
from typing import Final

from buddy.clock import Clock, parse_iso
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.automation import AutomationRepo, FocusSession
from buddy.log import log

CHECK_S: Final = 15.0


class FocusService:
    def __init__(self, repo: AutomationRepo, bus: EventBus, clock: Clock) -> None:
        self._repo = repo
        self._bus = bus
        self._clock = clock

    def active(self) -> FocusSession | None:
        return self._repo.active_focus()

    def start(self, minutes: int = 25, label: str = "") -> FocusSession:
        self.end()
        s = self._repo.start_focus(self._clock.now(), minutes, label)
        self._bus.publish(BuddyEvent("focus.started", {"minutes": minutes, "label": label}))
        return s

    def end(self) -> FocusSession | None:
        """Ends the running session (None when there is none) and reports how long it really lasted."""
        now = self._clock.now()
        s = self._repo.end_focus(now)
        if s is not None:
            minutes = math.floor((now - parse_iso(s.started_at)).total_seconds() / 60 + 0.5)
            self._bus.publish(BuddyEvent("focus.ended", {"minutes": minutes, "label": s.label}))
        return s

    def check_expiry(self) -> None:
        """Ends the active session once its time is up."""
        s = self._repo.active_focus()
        if s is not None and parse_iso(s.ends_at) <= self._clock.now():
            self.end()

    async def run_forever(self) -> None:
        while True:
            try:
                await asyncio.to_thread(self.check_expiry)
            except Exception as e:
                log("server", level="error", where="focus", error=repr(e))
            await asyncio.sleep(CHECK_S)
