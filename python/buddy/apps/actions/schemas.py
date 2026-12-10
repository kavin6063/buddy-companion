"""The wire shapes for /actions — field names match the TypeScript types in
src/shared/types/action.d.ts, so the frontend's existing types keep fitting."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from buddy.domain.actions import entities as d


class OnceScheduleIn(BaseModel):
    kind: Literal["once"]
    at: str
    lead_min: int | None = None
    snooze_min: int | None = None
    missed_policy: d.MissedPolicy | None = None


class RepeatScheduleIn(BaseModel):
    kind: Literal["repeat"]
    at: str
    local_time: str
    freq: d.RepeatFreq
    every: int = 1
    byday: list[d.Weekday] = Field(default_factory=list)
    until_at: str | None = None
    lead_min: int | None = None
    snooze_min: int | None = None
    missed_policy: d.MissedPolicy | None = None


class IntervalScheduleIn(BaseModel):
    kind: Literal["interval"]
    every_min: int = Field(ge=1, le=24 * 60)
    active_start: str | None = None
    active_end: str | None = None
    lead_min: int | None = 0
    snooze_min: int | None = None
    missed_policy: d.MissedPolicy | None = None


ScheduleIn = OnceScheduleIn | RepeatScheduleIn | IntervalScheduleIn


class ActionIn(BaseModel):
    type: d.ActionType
    title: str = Field(min_length=1, max_length=300)
    notes: str = ""
    tags: str = ""
    priority: Literal[1, 2, 3] = 2
    emoji: str | None = None
    alert_style: d.AlertStyle | None = None
    schedule: ScheduleIn | None = Field(default=None, discriminator="kind")

    def to_domain(self) -> d.ActionInput:
        s = self.schedule
        schedule: d.Schedule | None = None
        if isinstance(s, OnceScheduleIn):
            schedule = d.OnceSchedule(at=s.at, lead_min=s.lead_min, snooze_min=s.snooze_min, missed_policy=s.missed_policy)
        elif isinstance(s, RepeatScheduleIn):
            schedule = d.RepeatSchedule(
                at=s.at,
                local_time=s.local_time,
                freq=s.freq,
                every=max(1, s.every),
                byday=tuple(s.byday),
                until_at=s.until_at,
                lead_min=s.lead_min,
                snooze_min=s.snooze_min,
                missed_policy=s.missed_policy,
            )
        elif isinstance(s, IntervalScheduleIn):
            schedule = d.IntervalSchedule(
                every_min=s.every_min,
                active_start=s.active_start,
                active_end=s.active_end,
                lead_min=s.lead_min,
                snooze_min=s.snooze_min,
                missed_policy=s.missed_policy,
            )
        return d.ActionInput(
            type=self.type,
            title=self.title.strip(),
            schedule=schedule,
            notes=self.notes,
            tags=self.tags,
            priority=self.priority,
            emoji=self.emoji,
            alert_style=self.alert_style,
        )


class SnoozeIn(BaseModel):
    until: str


class PausedIn(BaseModel):
    paused: bool


class ReminderAtIn(BaseModel):
    at: str


class ResolveIn(BaseModel):
    type: Literal["done", "snooze", "dismiss", "pause", "timeout"]
    minutes: int | None = None
