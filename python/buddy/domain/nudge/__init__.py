"""The nudge gatekeeper (port of src/backend/nudge/): vocabulary, the decision table and the queueing manager."""

from buddy.domain.nudge.manager import QUEUE_TTL_MS, NudgeEffects, NudgeManager, RestoredCount, logical_day_key
from buddy.domain.nudge.policy import NUDGE, NudgeState, decide
from buddy.domain.nudge.types import Attention, Decision, DndMode, Nudge, NudgeOutcome, NudgeResult, Priority

__all__ = [
    "NUDGE",
    "QUEUE_TTL_MS",
    "Attention",
    "Decision",
    "DndMode",
    "Nudge",
    "NudgeEffects",
    "NudgeManager",
    "NudgeOutcome",
    "NudgeResult",
    "NudgeState",
    "Priority",
    "RestoredCount",
    "decide",
    "logical_day_key",
]
