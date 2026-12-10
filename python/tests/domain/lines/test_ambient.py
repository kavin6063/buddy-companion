"""Port of the ambient cases of tests/backend/lines/ambient.test.ts (clicks stay in TypeScript)."""

from datetime import datetime

from buddy.clock import local
from buddy.domain.lines.ambient import AMBIENT, CHATTINESS, band_for, fresh_memory, read_chattiness, return_context, task_context


def at(h: int, day: int = 27) -> datetime:
    return local(2026, 10, day, h, 0)  # Tue 27 Oct 2026


def never() -> float:
    return 0.99


def test_picks_the_time_band_for_a_return_at_08_14_19_and_23() -> None:
    ctxs = []
    for h in (8, 14, 19, 23):
        r = return_context(at(h), fresh_memory(), never)
        ctxs.append(r.ctx if r else None)
    assert ctxs == ["morning", "afternoon", "evening", "late-night"]
    assert [band_for(3), band_for(4), band_for(12), band_for(17), band_for(22)] == ["late-night", "morning", "afternoon", "evening", "late-night"]


def test_greets_once_per_band_per_day() -> None:
    first = return_context(at(9), fresh_memory(), never)
    assert first is not None
    assert return_context(at(11), first.mem, never) is None
    r13 = return_context(at(13), first.mem, never)
    assert r13 is not None and r13.ctx == "afternoon"
    r_next = return_context(at(9, 28), first.mem, never)
    assert r_next is not None and r_next.ctx == "morning"


def test_uses_a_welcome_back_line_40_percent_of_the_time_and_the_weekday_line_on_monday_friday_mornings() -> None:
    r = return_context(at(9), fresh_memory(), lambda: 0.1)
    assert r is not None and r.ctx == "idle.return"
    rolls = [0.5, 0.2]
    r = return_context(at(9, 26), fresh_memory(), lambda: rolls.pop(0) if rolls else 0)
    assert r is not None and r.ctx == "monday"
    r = return_context(at(9, 30), fresh_memory(), lambda: 0.45)
    assert r is not None and r.ctx == "friday"


def test_five_tasks_completed_in_a_minute_give_one_line() -> None:
    mem = fresh_memory()
    lines = 0
    for i in range(5):
        r = task_context(1_000_000 + i * 12_000, mem)
        if r is None:
            continue
        lines += 1
        mem = r.mem
    assert lines == 1
    assert task_context(1_000_000 + AMBIENT.task_gap_ms, mem) is not None


def test_quiet_chattiness_allows_at_most_2_ambient_lines_in_a_simulated_day() -> None:
    # The TS test drives NudgeManager, which is not ported yet; this applies the same cap and gap directly.
    limits = CHATTINESS["quiet"]
    t = at(8).timestamp() * 1000
    shown: list[float] = []
    for _ in range(60):
        if len(shown) < limits.cap and (not shown or t - shown[-1] >= limits.gap_ms):
            shown.append(t)
        t += 15 * 60_000
    assert len(shown) == 2


def test_reads_chattiness_with_balanced_as_the_default() -> None:
    assert [read_chattiness(v) for v in ("quiet", "chatty", "balanced", None, "loud")] == ["quiet", "chatty", "balanced", "balanced", "balanced"]
