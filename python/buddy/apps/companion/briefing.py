"""Daily Briefing: once per logical day on first use, built from the DB with
templates, never an LLM. An in-memory lock plus the briefing_log row stop two
triggers (wake + return) firing twice, and the row is written only once the nudge
was really shown. Ported from briefing/briefing.ts."""

from __future__ import annotations

import random
import threading
import time
from collections.abc import Callable
from datetime import datetime

from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.clock import parse_iso, to_iso
from buddy.domain.briefing.compose import BriefingExtra, BriefingFacts, ComposeOpts, briefing_mode, compose_full
from buddy.domain.lines.ambient import logical_day_key
from buddy.domain.lines.pick import pick_line
from buddy.domain.nudge.types import Nudge, NudgeOutcome
from buddy.infrastructure.db.repositories.companion import BriefingRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo

# Wait after unlock / wake / launch so the desktop has settled, then check again.
SETTLE_S = 8.0


def briefing_id(day: str) -> str:
    return f"brief-{day}"


def logical_day_start(dt: datetime) -> datetime:
    """04:00 local that opens the logical day containing `dt`."""
    local = dt.astimezone()
    start = local.replace(hour=4, minute=0, second=0, microsecond=0)
    if local.hour < 4:
        from datetime import timedelta

        start -= timedelta(days=1)
    return start


class BriefingService:
    def __init__(self, repo: BriefingRepo, config: ConfigRepo, nudges: NudgeService, sleep: Callable[[float], None] = time.sleep) -> None:
        self._repo = repo
        self._config = config
        self._nudges = nudges
        self._sleep = sleep
        self._busy = threading.Lock()
        # other features add one clause each (weather); wired in container.py
        self.extras_provider: Callable[[], list[BriefingExtra]] = list
        nudges.on_outcome(self._on_outcome)

    def _facts(self, now: datetime) -> BriefingFacts:
        start = logical_day_start(now)
        from datetime import timedelta

        end = start + timedelta(days=1)
        return BriefingFacts(
            name=self._config.get("user_name"),
            now=now,
            tasks_today=self._repo.count_due_between(to_iso(start), to_iso(end)),
            overdue=self._repo.count_due_before(to_iso(start)),
            reminders=[parse_iso(r) for r in self._repo.pending_reminders_between(to_iso(start), to_iso(end))],
        )

    def build(self, now: datetime, *, force_full: bool = False, rng: Callable[[], float] = random.random) -> dict[str, object] | None:
        """The briefing as a P1 nudge payload, or None when it's past the window and afternoon mode is "skip"."""
        cfg = self._config
        mode = "full" if force_full else briefing_mode(now, cfg.get("briefing_window_end"), cfg.get("briefing_afternoon_mode"))
        if mode is None:
            return None
        vars_ = {"name": cfg.get("user_name"), "buddy": cfg.get("buddy_name")}
        closing_line = pick_line("briefing.closing", vars_, rng) if rng() < 0.3 else None
        text, detail = compose_full(
            self._facts(now),
            ComposeOpts(
                mode=mode,
                show_overdue=cfg.get("briefing_show_overdue") != "no",
                hour12=True,
                variant=int(rng() * 3),
                closing=closing_line.text if closing_line else None,
                extras=self.extras_provider() if mode == "full" else (),
            ),
        )
        day = logical_day_key(now)
        h, _, m = cfg.get("briefing_window_end").partition(":")
        local = now.astimezone()
        try:
            window_end = local.replace(hour=int(h), minute=int(m or 0), second=0, microsecond=0)
        except ValueError:
            window_end = local.replace(hour=14, minute=0, second=0, microsecond=0)
        from datetime import timedelta

        expires = window_end if mode == "full" else logical_day_start(now) + timedelta(days=1)
        p: dict[str, object] = {
            "text": text,
            "mood": "happy",
            "links": [{"label": "Details", "route": "/tasks"}],
            "nudge": {"id": briefing_id(day), "kind": "briefing", "priority": 1, "expiresAt": expires.timestamp() * 1000, "dailyCap": 1},
        }
        if detail:
            p["detail"] = detail
        return p

    def trigger(self) -> None:
        """First use of the day (launch, wake, back from a break). Runs on a worker thread: it waits to settle."""
        if not self._busy.acquire(blocking=False):
            return
        try:
            if self._config.get("briefing_enabled") == "no" or self._repo.shown(logical_day_key(datetime.now().astimezone())):
                return
            self._sleep(SETTLE_S)
            now = datetime.now().astimezone()
            if self._repo.shown(logical_day_key(now)):
                return
            p = self.build(now)
            if p is not None:
                self._nudges.request(p)
        finally:
            self._busy.release()

    def replay(self) -> None:
        """ "briefing" typed, /briefing, or the tray item: shown again (bypasses caps and the once-a-day rule)."""
        p = self.build(datetime.now().astimezone(), force_full=True)
        if p is not None:
            p.pop("nudge", None)
            self._nudges.request(p)

    def _on_outcome(self, n: Nudge, outcome: NudgeOutcome) -> None:
        """The day counts as briefed only once the bubble was really shown."""
        if outcome == "shown" and n.id.startswith("brief-"):
            self._repo.mark_shown(n.id.removeprefix("brief-"), now_ms())
