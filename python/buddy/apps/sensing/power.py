"""Low Battery Sign: polls pmset, warns at each level once per discharge (a P1 nudge
the overlay draws as the "plug me in" sign), celebrates every plug-in, and clears
the sign — and any warning still queued — the moment charging starts.
Ported from overlay/useBattery.ts; the drawing stays in the overlay."""

from __future__ import annotations

import asyncio
from typing import Any

from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.lines.pick import line_text
from buddy.domain.power.battery import (
    BatteryState,
    PowerReading,
    battery_step,
    fresh_battery,
    parse_charged_at,
    parse_levels,
    parse_pmset,
    poll_interval,
    warning_text,
)
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.system import macos
from buddy.infrastructure.ws.hub import Hub
from buddy.log import log

# Queued warnings give up after this (they are also dropped the moment charging starts).
WARNING_TTL_MS = 6 * 3_600_000
# The "charged to" note is soft (P2): it waits this long for a quiet moment, and is dropped at once on unplugging.
CHARGED_TTL_MS = 30 * 60_000
# Checking again when the battery feature is switched off.
DISABLED_POLL_S = 30.0


class PowerService:
    def __init__(self, hub: Hub, config: ConfigRepo, nudges: NudgeService, dnd: DndService) -> None:
        self._hub = hub
        self._config = config
        self._nudges = nudges
        self._dnd = dnd
        self._state: BatteryState = fresh_battery()
        self._last: PowerReading | None = None
        self.sign_up = False

    def _warn(self, level: int, percent: int) -> None:
        levels = parse_levels(self._config.get("battery_levels"))
        text = warning_text(level, percent, levels)
        critical = level == min(levels)
        # losing unsaved work beats an interruption: the critical level gets a silent notification through soft DND
        dnd_exception = (
            critical and self._dnd.mode() == "soft" and self._config.get("dnd_battery_exception") != "no" and self._config.get("battery_critical_notification") != "no"
        )
        hidden = not self._nudges.overlay().visible
        if dnd_exception or (hidden and level <= 10):
            self._hub.post("notify", {"title": self._config.get("buddy_name") or "Buddy", "body": text, "silent": True})
        self._nudges.request(
            {
                "text": text,
                "mood": "alert",
                "battery": level,
                # the overlay gives a worried bounce for the middle levels; the critical one just stays put
                "batteryCritical": critical,
                "nudge": {"id": f"bat-{level}", "kind": "battery", "priority": 1, "expiresAt": now_ms() + WARNING_TTL_MS},
            }
        )

    def _charged(self, percent: int) -> None:
        """A soft "you can unplug me": the buddy waves the charging battery with a bubble, no sound, no walk."""
        if self._dnd.mode() is not None:
            return
        vars_ = {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}
        text = f"Battery's at {percent}%! " + line_text("battery.charged", vars_, "You can unplug me now.")
        self._nudges.request(
            {
                "text": text,
                "mood": "happy",
                "charged": percent,
                "nudge": {"id": f"chg-{now_ms():.0f}", "kind": "battery_charged", "priority": 2, "expiresAt": now_ms() + CHARGED_TTL_MS},
            }
        )

    def _clear_sign(self) -> None:
        self._nudges.discard(kind="battery")
        self.sign_up = False

    def tick(self) -> float | None:
        """One reading; returns the next delay in seconds, or None to stop (a desktop Mac has no battery)."""
        if self._config.get("battery_enabled") == "no":
            return DISABLED_POLL_S
        reading = parse_pmset(macos.power_status())
        if reading is not None:
            if self._last is not None and self._last.charging and not reading.charging:
                self._nudges.discard(kind="battery_charged")  # unplugged: a queued "charged" note is stale
            self._last = reading
            charged_at = parse_charged_at(self._config.get("battery_charged_at"))
            step = battery_step(self._state, reading, parse_levels(self._config.get("battery_levels")), charged_at)
            self._state = step.state
            a = step.action
            if a.type == "show":
                self.sign_up = True
                self._warn(a.level, a.percent)
            elif a.type == "plugged":
                self._clear_sign()
                event: dict[str, Any] = {"event": "plugged"}
                # the charger was just connected: a happy emote, a hop and a thank-you (not while napping)
                if self._config.get("battery_celebrate") != "no" and self._dnd.mode() is None:
                    vars_ = {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}
                    event["line"] = line_text("battery.plugged", vars_, "Ahh, thank you!")
                self._hub.post("battery", event)
            elif a.type == "charged":
                self._charged(a.percent)
            elif a.type == "dismiss":
                self._clear_sign()
                self._hub.post("battery", {"event": "dismiss"})
            elif a.type == "stop":
                return None
        return poll_interval(self._last, self._state.sign is not None) / 1000

    async def run_forever(self) -> None:
        while True:
            try:
                delay = await asyncio.to_thread(self.tick)
            except Exception as e:
                log("server", level="error", where="battery", error=repr(e))
                delay = DISABLED_POLL_S
            if delay is None:
                log("server", msg="no battery: power polling stopped")
                return
            await asyncio.sleep(delay)
