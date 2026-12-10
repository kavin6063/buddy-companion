from __future__ import annotations

from typing import Any, cast

from buddy.domain.actions.entities import WEEKDAYS, IntervalSchedule, OnceSchedule, RepeatSchedule, Schedule
from buddy.infrastructure.db.connection import Database

_FREQS = ("daily", "weekly", "monthly", "yearly")
_POLICIES = ("skip", "notify_once", "fire_if_recent")


def _to_schedule(r: dict[str, Any]) -> Schedule | None:
    """A stored row as a Schedule; rows that don't make sense read as no schedule."""
    from buddy.domain.actions.entities import MissedPolicy, RepeatFreq, Weekday

    lead_min = int(r["lead_min"]) if r["lead_min"] is not None else None
    snooze_min = int(r["snooze_min"]) if r["snooze_min"] is not None else None
    policy = cast(MissedPolicy, r["missed_policy"]) if r["missed_policy"] in _POLICIES else None
    if r["kind"] == "once" and r["at"]:
        return OnceSchedule(at=r["at"], lead_min=lead_min, snooze_min=snooze_min, missed_policy=policy)
    if r["kind"] == "repeat" and r["at"] and r["local_time"] and r["freq"] in _FREQS:
        byday = cast(tuple[Weekday, ...], tuple(d.strip() for d in (r["byday"] or "").split(",") if d.strip() in WEEKDAYS))
        return RepeatSchedule(
            at=r["at"],
            local_time=r["local_time"],
            freq=cast(RepeatFreq, r["freq"]),
            every=max(1, int(r["every"] or 1)),
            byday=byday,
            until_at=r["until_at"],
            lead_min=lead_min,
            snooze_min=snooze_min,
            missed_policy=policy,
        )
    if r["kind"] == "interval" and r["every_min"] and int(r["every_min"]) > 0:
        return IntervalSchedule(
            every_min=int(r["every_min"]),
            active_start=r["active_start"],
            active_end=r["active_end"],
            lead_min=lead_min,
            snooze_min=snooze_min,
            missed_policy=policy,
        )
    return None


class SqliteSchedulesRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def get(self, action_id: int) -> Schedule | None:
        rows = self._db.select("SELECT * FROM schedules WHERE action_id = $1", [action_id])
        return _to_schedule(rows[0]) if rows else None

    def all(self) -> dict[int, Schedule]:
        out: dict[int, Schedule] = {}
        for r in self._db.select("SELECT * FROM schedules"):
            s = _to_schedule(r)
            if s is not None:
                out[int(r["action_id"])] = s
        return out

    def save(self, action_id: int, s: Schedule | None) -> None:
        self._db.execute("DELETE FROM schedules WHERE action_id = $1", [action_id])
        if s is None:
            return
        row = {
            "action_id": action_id,
            "kind": s.kind,
            "at": s.at if not isinstance(s, IntervalSchedule) else None,
            "local_time": s.local_time if isinstance(s, RepeatSchedule) else None,
            "freq": s.freq if isinstance(s, RepeatSchedule) else None,
            "every": s.every if isinstance(s, RepeatSchedule) else 1,
            "byday": ",".join(s.byday) if isinstance(s, RepeatSchedule) else "",
            "until_at": s.until_at if isinstance(s, RepeatSchedule) else None,
            "every_min": s.every_min if isinstance(s, IntervalSchedule) else None,
            "active_start": s.active_start if isinstance(s, IntervalSchedule) else None,
            "active_end": s.active_end if isinstance(s, IntervalSchedule) else None,
            "lead_min": s.lead_min,
            "snooze_min": s.snooze_min,
            "missed_policy": s.missed_policy,
        }
        cols = list(row.keys())
        placeholders = ", ".join(f"${i + 1}" for i in range(len(cols)))
        self._db.execute(f"INSERT INTO schedules ({', '.join(cols)}) VALUES ({placeholders})", list(row.values()))
