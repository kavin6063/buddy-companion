"""The running scheduler instance, reachable by the debug tick endpoint."""

from __future__ import annotations

from buddy.apps.actions.scheduler import Scheduler

_scheduler: Scheduler | None = None


def set_scheduler(s: Scheduler | None) -> None:
    global _scheduler
    _scheduler = s


def scheduler() -> Scheduler | None:
    return _scheduler
