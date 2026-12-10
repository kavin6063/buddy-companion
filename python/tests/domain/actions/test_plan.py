"""Ported from tests/backend/actions/plan.test.ts."""

from __future__ import annotations

from datetime import datetime

from buddy.clock import local, to_iso
from buddy.domain.actions.entities import Occurrence
from buddy.domain.actions.input_ import parse_rule, schedule_at, schedule_every
from buddy.domain.actions.plan import PlanInput, plan_next


def at(d: int, h: int, m: int = 0) -> datetime:
    return local(2026, 10, d, h, m)


def occ(scheduled: datetime, resolved: datetime | None = None) -> Occurrence:
    return Occurrence(1, 1, to_iso(scheduled), None, "pending", 0, None, to_iso(resolved) if resolved else None)


def base(**kw: object) -> PlanInput:
    args: dict[str, object] = {"type": "task", "status": "active", "schedule": None, "open": None, "last": None}
    args.update(kw)
    return PlanInput(**args)  # type: ignore[arg-type]


def test_one_off_gets_exactly_one_occurrence_with_lead() -> None:
    s = schedule_at(at(25, 9), None, 10)
    p = plan_next(base(schedule=s), at(24, 10))
    assert p.create is not None
    assert p.create.scheduled_for == at(25, 9) and p.create.fire_at == at(25, 8, 50)
    again = plan_next(base(schedule=s, last=occ(at(25, 9)), open=occ(at(25, 9))), at(24, 10))
    assert again.create is None


def test_answered_one_off_reminder_finishes_task_stays() -> None:
    s = schedule_at(at(24, 9), None, 0)
    assert plan_next(base(type="reminder", schedule=s, last=occ(at(24, 9), at(24, 9))), at(24, 10)).finish is True
    assert plan_next(base(type="task", schedule=s, last=occ(at(24, 9)), open=occ(at(24, 9))), at(24, 10)).finish is False


def test_moved_one_off_gets_a_fresh_occurrence() -> None:
    s = schedule_at(at(26, 9), None, 0)
    p = plan_next(base(type="reminder", schedule=s, last=occ(at(24, 9), at(24, 9))), at(24, 10))
    assert p.create is not None and p.create.scheduled_for == at(26, 9)


def test_repeating_task_left_undone_rolls_over_at_the_next_slot() -> None:
    s = schedule_at(at(23, 9), parse_rule("FREQ=DAILY"), 0)
    open_ = occ(at(23, 9))
    assert plan_next(base(schedule=s, open=open_, last=open_), at(23, 18)).create is None
    p = plan_next(base(schedule=s, open=open_, last=open_), at(24, 9, 1))
    assert p.close_stale is True and p.create is not None and p.create.scheduled_for == at(24, 9)


def test_completing_todays_repeat_schedules_tomorrows() -> None:
    s = schedule_at(at(24, 9), parse_rule("FREQ=DAILY"), 0)
    p = plan_next(base(schedule=s, last=occ(at(24, 9), at(24, 16))), at(24, 16))
    assert p.create is not None and p.create.scheduled_for == at(25, 9)


def test_intervals_count_from_last_answer_or_now_when_restarted() -> None:
    s = schedule_every(30, None)
    p = plan_next(base(type="reminder", schedule=s), at(24, 10))
    assert p.create is not None and p.create.scheduled_for == at(24, 10, 30)
    last = occ(at(24, 10, 30), at(24, 10, 40))
    p2 = plan_next(base(type="reminder", schedule=s, last=last), at(24, 10, 40))
    assert p2.create is not None and p2.create.scheduled_for == at(24, 11, 10)
    p3 = plan_next(base(type="reminder", schedule=s, last=last), at(24, 12), from_now=True)
    assert p3.create is not None and p3.create.scheduled_for == at(24, 12, 30)


def test_paused_and_finished_plan_nothing() -> None:
    s = schedule_every(30, None)
    p = plan_next(base(type="reminder", status="paused", schedule=s), at(24, 10))
    assert p.create is None and p.finish is False
    assert plan_next(base(type="task", status="done", schedule=s), at(24, 10)).create is None
