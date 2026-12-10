"""What to do with an occurrence found late, because the app was closed or the
Mac was asleep when it was due."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from buddy.domain.actions.entities import ActionType, IntervalSchedule, MissedPolicy, Schedule

# Up to this late is just tick jitter, not "missed".
LATE = timedelta(minutes=2)


@dataclass(frozen=True)
class MissedRule:
    policy: MissedPolicy
    grace: timedelta  # fire_if_recent: still fire when at most this late


def missed_rule(type_: ActionType, schedule: Schedule) -> MissedRule:
    """Defaults per type: a late task alerts once; a reminder is only useful close to its
    time (30 min); an alarm hours late is noise (10 min, then one "you missed it" note);
    intervals skip the backlog."""
    grace = timedelta(minutes=10 if type_ == "alarm" else 30)
    if schedule.missed_policy:
        return MissedRule(schedule.missed_policy, grace)
    if isinstance(schedule, IntervalSchedule):
        return MissedRule("skip", timedelta(0))
    if type_ == "task":
        return MissedRule("notify_once", timedelta(0))
    return MissedRule("fire_if_recent", grace)


MissedDecision = Literal["fire", "skip", "missed"]


def missed_decision(rule: MissedRule, fire_at: datetime, now: datetime) -> MissedDecision:
    """fire = deliver it now; skip = drop it quietly; missed = record it and mention it once."""
    late = now - fire_at
    if late <= LATE:
        return "fire"
    if rule.policy == "skip":
        return "skip"
    if rule.policy == "notify_once":
        return "fire"
    return "fire" if late <= rule.grace else "missed"
