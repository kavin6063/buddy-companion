"""Samples the overlay's last attention report every few seconds and credits the time to the logical day. The overlay
already reports every 10 s (idle seconds, window visible, whether a coding app is in front), so nothing new runs in the UI."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from datetime import timedelta
from typing import Any, Final

from buddy.apps.companion.briefing import logical_day_start
from buddy.apps.companion.nudges import NudgeService
from buddy.clock import Clock
from buddy.domain.activity.stats import ActivityDay, heat_thresholds, streaks, totals
from buddy.domain.activity.tracker import credit_interval
from buddy.domain.lines.ambient import logical_day_key
from buddy.infrastructure.db.repositories.activity import ActivityRepo
from buddy.log import log

SAMPLE_S: Final = 10.0


def _day_json(d: ActivityDay) -> dict[str, Any]:
    return {"day": d.day, "activeS": d.active_s, "codingS": d.coding_s, "firstSeenAt": d.first_seen_at, "lastSeenAt": d.last_seen_at}


class ActivityService:
    def __init__(self, nudges: NudgeService, repo: ActivityRepo, clock: Clock, monotonic: Callable[[], float] = time.monotonic) -> None:
        self._nudges = nudges
        self._repo = repo
        self._clock = clock
        self._monotonic = monotonic
        self._last: float | None = None

    def sample(self) -> None:
        """One look at the overlay's last report; credits the time since the previous look."""
        now_m = self._monotonic()
        report = self._nudges.fresh_overlay()
        last = self._last
        # a stale report (the overlay is closed or reloading) gives nothing to measure from, in either direction
        self._last = None if report is None else now_m
        if report is None or last is None:
            return
        active, coding = credit_interval(now_m - last, visible=report.visible, idle_s=report.idle_s, coding=report.coding)
        if active:
            now = self._clock.now()
            self._repo.add(logical_day_key(now), active, coding, now.timestamp() * 1000)

    async def run_forever(self) -> None:
        while True:
            try:
                await asyncio.to_thread(self.sample)
            except Exception as e:
                log("server", level="error", where="activity", error=repr(e))
            await asyncio.sleep(SAMPLE_S)

    def overview(self, days: int) -> dict[str, Any]:
        """Everything the Developer tab shows: the last `days` days, all-time totals and streaks, and the heat cut points."""
        now = self._clock.now()
        today = logical_day_key(now)
        start = logical_day_key(logical_day_start(now) - timedelta(days=days - 1))
        everything = self._repo.list_from("0000-00-00")
        window = [d for d in everything if d.day >= start]
        t = totals(everything)
        s = streaks((d.day for d in everything if d.active_s > 0), today)
        return {
            "todayKey": today,
            "trackingSince": self._repo.tracking_since(),
            "days": [_day_json(d) for d in window],
            "totals": {"activeS": t.active_s, "codingS": t.coding_s, "daysVisited": t.days_visited, "codingDays": t.coding_days},
            "streak": {"current": s.current, "longest": s.longest},
            "thresholds": {
                "active": list(heat_thresholds([d.active_s for d in window])),
                "coding": list(heat_thresholds([d.coding_s for d in window])),
            },
        }

    def wipe(self) -> None:
        self._repo.wipe()
