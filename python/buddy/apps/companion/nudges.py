"""The nudge gatekeeper's home: every unprompted line the buddy says passes through
here, whether the scheduler, a service or the overlay asked for it. The manager
(domain/nudge) decides; this service supplies attention, draws through the hub,
logs outcomes, and keeps the daily counters alive across restarts.

Attention is split by who knows it: DND and quiet hours are server state; typing,
fullscreen, a visible P1 bubble and gentle mode come from the overlay (it reports
them on change and with every request, and the last report goes stale after 30 s)."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from buddy.domain.actions.schedule import in_time_range
from buddy.domain.nudge.manager import NudgeManager
from buddy.domain.nudge.types import Attention, DndMode, Nudge, NudgeOutcome
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.companion import NudgeLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ws.hub import Hub

# An overlay report older than this no longer describes the user.
ATTENTION_TTL_S = 30.0


@dataclass
class OverlayAttention:
    fullscreen: bool = False
    typing: bool = False
    p1_visible: bool = False
    visible: bool = True  # the overlay window itself is on screen
    idle_s: float = 0.0  # seconds since the last keyboard/mouse input
    coding: bool = False  # a coding app is in front (only this boolean is reported, never which app)
    at: float = 0.0  # monotonic seconds of the report


def now_ms() -> float:
    return time.time() * 1000


class NudgeService:
    def __init__(self, hub: Hub, bus: EventBus, log: NudgeLogRepo, config: ConfigRepo, now: Callable[[], float] = now_ms) -> None:
        self._hub = hub
        self._bus = bus
        self._log = log
        self._config = config
        self._now = now
        self._lock = threading.RLock()
        self._overlay = OverlayAttention()
        self._dnd: Callable[[], DndMode | None] = lambda: None
        # gentle mode (a low mood today) until this epoch ms: set by the mood service
        self.gentle_until_ms: float | None = None
        self._on_outcome: list[Callable[[Nudge, NudgeOutcome], None]] = []
        self._manager = NudgeManager(self, now)

    # ---------- wiring ----------

    def bind_dnd(self, mode: Callable[[], DndMode | None]) -> None:
        self._dnd = mode

    def on_outcome(self, fn: Callable[[Nudge, NudgeOutcome], None]) -> None:
        """Other services hear what happened to their nudges (the briefing logs only `shown`)."""
        self._on_outcome.append(fn)

    def restore(self, since_ms: float) -> None:
        """Today's caps survive a restart."""
        counts = self._log.shown_since(since_ms)
        with self._lock:
            self._manager.restore([(c.kind, c.priority, c.n) for c in counts])

    # ---------- the effects the manager calls (NudgeEffects) ----------

    def show(self, n: Nudge) -> None:
        self._hub.post("nudge.show", {"payload": n.payload, "nudge": {"id": n.id, "kind": n.kind, "priority": n.priority}})

    def notify(self, n: Nudge, silent: bool) -> None:
        if n.payload.get("notified"):
            return
        title = self._config.get("buddy_name") or "Buddy"
        self._hub.post("notify", {"title": title, "body": str(n.payload.get("text", "")), "silent": silent})

    def outcome(self, n: Nudge, outcome: NudgeOutcome) -> None:
        at = self._now()
        self._log.log(n.id, n.kind, n.priority, outcome, at)
        self._bus.publish(BuddyEvent("nudge.outcome", {"id": n.id, "kind": n.kind, "outcome": outcome}))
        for fn in self._on_outcome:
            fn(n, outcome)

    # ---------- attention ----------

    def report_attention(self, a: dict[str, Any]) -> None:
        """The overlay's view of the user (a partial report keeps the other fields)."""
        with self._lock:
            o = self._overlay
            self._overlay = OverlayAttention(
                fullscreen=bool(a.get("fullscreen", o.fullscreen)),
                typing=bool(a.get("typing", o.typing)),
                p1_visible=bool(a.get("p1Visible", o.p1_visible)),
                visible=bool(a.get("visible", o.visible)),
                idle_s=float(a.get("idleS", o.idle_s) or 0.0),
                coding=bool(a.get("coding", o.coding)),
                at=time.monotonic(),
            )

    def attention(self) -> Attention:
        now = self._now()
        o = self._overlay
        fresh = time.monotonic() - o.at <= ATTENTION_TTL_S
        quiet = self._config.get("quiet_hours_enabled") == "yes" and in_time_range(
            _local(now), self._config.get("quiet_hours_start"), self._config.get("quiet_hours_end")
        )
        return Attention(
            dnd=self._dnd(),
            fullscreen=fresh and o.fullscreen,
            quiet_hours=quiet,
            typing=fresh and o.typing,
            p1_visible=fresh and o.p1_visible,
            gentle=self.gentle_until_ms is not None and self.gentle_until_ms > now,
        )

    def fresh_overlay(self) -> OverlayAttention | None:
        """The overlay's last report, or None when it is stale. Unlike `overlay()`, never a made-up one that looks active."""
        o = self._overlay
        return o if time.monotonic() - o.at <= ATTENTION_TTL_S and o.at > 0 else None

    def overlay(self) -> OverlayAttention:
        """The overlay's last report, or a neutral one when it is stale (window closed, overlay reloading)."""
        o = self._overlay
        if time.monotonic() - o.at > ATTENTION_TTL_S:
            return OverlayAttention()
        return o

    # ---------- the door ----------

    def request(self, payload: dict[str, Any], attention: dict[str, Any] | None = None) -> str:
        """A line someone wants said. Reactive lines (no `nudge`) go straight to the windows."""
        n = Nudge.from_say(payload)
        if n is None:
            self._hub.post("say", payload)
            return "shown"
        with self._lock:
            if attention:
                self.report_attention(attention)
            return self._manager.request(n, self.attention())

    def flush(self) -> None:
        with self._lock:
            if self._manager.pending():
                self._manager.flush(self.attention())

    def pending(self) -> int:
        with self._lock:
            return self._manager.pending()

    def discard(self, *, min_priority: int | None = None, kind: str | None = None) -> None:
        with self._lock:
            self._manager.discard_where(min_priority=min_priority, kind=kind)

    def outcome_from_overlay(self, nudge_id: str, outcome: str) -> None:
        with self._lock:
            if outcome == "acted":
                self._manager.acted(nudge_id)
            elif outcome == "dismissed":
                self._manager.dismissed(nudge_id)
            elif outcome == "expired":
                self._manager.expired(nudge_id)


def _local(ms: float) -> Any:
    from datetime import datetime

    return datetime.fromtimestamp(ms / 1000).astimezone()
