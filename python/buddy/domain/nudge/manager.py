"""NudgeManager: the one door between features and the user (port of src/backend/nudge/manager.ts).

It owns the queue, the daily counters, the gap and the dismissal back-off; `policy.decide` decides, and the
injected effects draw, notify and log. The clock is injected (epoch ms).
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Final, Protocol

from buddy.domain.nudge.policy import NUDGE, NudgeState, decide
from buddy.domain.nudge.types import Attention, Decision, Nudge, NudgeOutcome, NudgeResult, Priority

# How long a queued nudge waits when it doesn't say (P3 is never queued).
QUEUE_TTL_MS: Final[dict[Priority, int]] = {0: 24 * 3_600_000, 1: 2 * 3_600_000, 2: 30 * 60_000, 3: 0}

# Hour (local) when a "logical day" starts, so a 1 a.m. session still belongs to the previous day.
DAY_START_HOUR: Final = 4


def logical_day_key(ms: float) -> str:
    """Local-day key ("2026-10-24") where the day starts at 04:00 local time."""
    d = datetime.fromtimestamp(ms / 1000 - DAY_START_HOUR * 3600).astimezone()
    return d.strftime("%Y-%m-%d")


def _epoch_ms() -> float:
    return time.time() * 1000


class NudgeEffects(Protocol):
    def show(self, n: Nudge) -> None: ...
    def notify(self, n: Nudge, silent: bool) -> None: ...
    def outcome(self, n: Nudge, outcome: NudgeOutcome) -> None: ...


@dataclass(frozen=True, slots=True)
class RestoredCount:
    kind: str
    priority: Priority
    n: int


@dataclass(slots=True)
class _Queued:
    nudge: Nudge
    not_before: float
    seq: int


class NudgeManager:
    def __init__(self, effects: NudgeEffects, now: Callable[[], float] = _epoch_ms) -> None:
        self._effects = effects
        self._now = now
        self._queue: list[_Queued] = []
        self._seq = 0
        self._day = ""
        self._by_priority: dict[int, int] = {}
        self._by_kind: dict[str, int] = {}
        self._last_kind_at: dict[str, float] = {}
        self._last_shown_at = -math.inf
        self._dismissals = 0
        self._gap_ms: float = NUDGE.gap_ms
        self._shown: dict[str, Nudge] = {}

    def restore(self, counts: Iterable[RestoredCount | tuple[str, int, int]]) -> None:
        """Seeds today's counters (from nudge_log) so caps survive a restart. Items are (kind, priority, n)."""
        self._roll_day()
        for c in counts:
            kind, priority, n = (c.kind, c.priority, c.n) if isinstance(c, RestoredCount) else c
            self._by_priority[priority] = self._by_priority.get(priority, 0) + n
            self._by_kind[kind] = self._by_kind.get(kind, 0) + n

    def request(self, n: Nudge, a: Attention) -> NudgeResult:
        self._roll_day()
        self._queue = [q for q in self._queue if q.nudge.id != n.id]
        if n.expires_at is not None and n.expires_at <= self._now():
            return self._finish(n, "drop")
        return self._finish(n, decide(n, a, self._state(n, False)))

    def flush(self, a: Attention) -> None:
        """Re-evaluates the queue (after DND, fullscreen or typing ends, and on a timer). Shows at most one item."""
        self._roll_day()
        t = self._now()
        for q in sorted(self._queue, key=lambda x: (x.nudge.priority, x.seq)):
            if self._expiry(q.nudge) <= t:
                self._remove(q)
                self._effects.outcome(q.nudge, "dropped")
                continue
            if q.not_before > t:
                continue
            d = decide(q.nudge, a, self._state(q.nudge, True))
            if d == "queue":
                continue
            if d == "delay":
                q.not_before = t + NUDGE.typing_delay_ms
                continue
            self._remove(q)
            self._finish(q.nudge, d, requeued=True)
            if d != "drop":
                return  # one at a time

    def dismissed(self, nudge_id: str) -> None:
        """The user closed a shown nudge without acting on it; three in a row double the gap for the day."""
        n = self._shown.pop(nudge_id, None)
        if n is None:
            return
        self._effects.outcome(n, "dismissed")
        if n.priority == 0:
            return
        self._dismissals += 1
        if self._dismissals >= NUDGE.dismiss_streak:
            self._gap_ms = NUDGE.gap_ms * 2

    def expired(self, nudge_id: str) -> None:
        """A shown bubble timed out untouched: logged, never counted as a dismissal (ignoring is not refusing)."""
        n = self._shown.pop(nudge_id, None)
        if n is None:
            return
        self._effects.outcome(n, "expired")

    def acted(self, nudge_id: str) -> None:
        """The user pressed one of a shown nudge's actions."""
        n = self._shown.pop(nudge_id, None)
        if n is None:
            return
        self._dismissals = 0
        self._effects.outcome(n, "acted")

    def discard(self, match: Callable[[Nudge], bool]) -> None:
        """Drops queued nudges matching a filter (DND on clears P2/P3)."""
        for q in [x for x in self._queue if match(x.nudge)]:
            self._remove(q)
            self._effects.outcome(q.nudge, "dropped")

    def discard_where(self, min_priority: int | None = None, kind: str | None = None) -> None:
        """Declarative `discard`: drops queued nudges with priority >= `min_priority` and/or of `kind` (both must match when given)."""

        def match(n: Nudge) -> bool:
            if min_priority is not None and n.priority < min_priority:
                return False
            return kind is None or n.kind == kind

        self.discard(match)

    def pending(self) -> int:
        return len(self._queue)

    def queued_ids(self) -> list[str]:
        """Queued nudge ids in insertion order (introspection only)."""
        return [q.nudge.id for q in sorted(self._queue, key=lambda x: x.seq)]

    def _finish(self, n: Nudge, d: Decision, requeued: bool = False) -> NudgeResult:
        if d == "show":
            self._mark_shown(n)
            self._effects.show(n)
            self._effects.outcome(n, "shown")
            return "shown"
        if d in ("notify", "silent-notify"):
            self._mark_shown(n)
            self._effects.notify(n, d == "silent-notify")
            self._effects.outcome(n, "shown")
            return "shown"
        if d in ("queue", "delay"):
            t = self._now()
            self._queue.append(
                _Queued(
                    nudge=replace(n, expires_at=t + QUEUE_TTL_MS[n.priority]) if n.expires_at is None else n,
                    not_before=t + NUDGE.typing_delay_ms if d == "delay" else 0,
                    seq=self._seq,
                )
            )
            self._seq += 1
            if not requeued:
                self._effects.outcome(n, "queued")
            return "queued"
        self._effects.outcome(n, "dropped")
        return "dropped"

    def _mark_shown(self, n: Nudge) -> None:
        t = self._now()
        self._by_priority[n.priority] = self._by_priority.get(n.priority, 0) + 1
        self._by_kind[n.kind] = self._by_kind.get(n.kind, 0) + 1
        self._last_kind_at[n.kind] = t
        if n.priority > 0:
            self._last_shown_at = t
        self._shown[n.id] = n

    def _state(self, n: Nudge, from_queue: bool) -> NudgeState:
        t = self._now()
        return NudgeState(
            since_last_ms=t - self._last_shown_at,
            since_kind_ms=t - self._last_kind_at.get(n.kind, -math.inf),
            shown_by_priority=self._by_priority.get(n.priority, 0),
            shown_by_kind=self._by_kind.get(n.kind, 0),
            gap_ms=self._gap_ms,
            p1_queued=any(q.nudge.priority == 1 and q.nudge.id != n.id for q in self._queue),
            from_queue=from_queue,
        )

    @staticmethod
    def _expiry(n: Nudge) -> float:
        return math.inf if n.expires_at is None else n.expires_at

    def _remove(self, q: _Queued) -> None:
        self._queue = [x for x in self._queue if x is not q]

    def _roll_day(self) -> None:
        """A new logical day resets caps, back-off and the gap."""
        day = logical_day_key(self._now())
        if day == self._day:
            return
        self._day = day
        self._by_priority.clear()
        self._by_kind.clear()
        self._dismissals = 0
        self._gap_ms = NUDGE.gap_ms
