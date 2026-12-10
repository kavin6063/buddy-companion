"""How a due occurrence is announced: the SayPayload the overlay renders.
The nudge id is stable per occurrence (and per alarm ring), so a second tick
or a second window can never queue the same alert twice."""

from __future__ import annotations

import re
from typing import Any

from buddy.domain.actions.entities import Action, Schedule
from buddy.domain.actions.lifecycle import alert_kind

SCENE_STYLES = ("swing", "walk", "random")

# Held values starting with "obj:" name a built-in pixel prop instead of an emoji.
PROP_OBJECTS = {"bottle": "💧", "sign_plug": "🔌", "battery_charge": "🔋", "umbrella": "☂️"}


def display_emoji(value: str | None, fallback: str = "") -> str:
    """A printable glyph for a held value (chips, lists, bubbles, notifications)."""
    if not value:
        return fallback
    if value.startswith("obj:"):
        return PROP_OBJECTS.get(value[4:], fallback)
    return value


# A sensible held object for a title, or None to use the avatar default (ported from reminders.ts).
GUESSES: list[tuple[str, str]] = [
    (r"\b(water|hydrat\w*|drink\b)", "obj:bottle"),
    (r"\b(break|coffee|tea|rest)\b", "☕"),
    (r"\b(stretch\w*|exercise|workout|gym|push-?ups?|walk)\b", "💪"),
    (r"\b(meds?|medicine|pills?|vitamins?)\b", "💊"),
    (r"\b(read|reading|study|book)\b", "📚"),
    (r"\b(meditat\w*|breathe|breathing|yoga)\b", "🧘"),
    (r"\b(eat|lunch|dinner|breakfast|snack)\b", "🍎"),
    (r"\b(sleep|bed|nap)\b", "😴"),
    (r"\b(work|finish|code|email|report|deploy)\b", "💻"),
]


def guess_emoji(title: str) -> str | None:
    for pattern, emoji in GUESSES:
        if re.search(pattern, title, re.IGNORECASE):
            return emoji
    return None


def is_scene(action: Action) -> bool:
    """Does this action announce itself with the buddy scene? Alarms always do."""
    return action.type == "alarm" or (action.alert_style in SCENE_STYLES)


def occurrence_say(action: Action, schedule: Schedule | None, occ_id: int, rings: int) -> dict[str, Any]:
    """The SayPayload (same shape the overlay has always consumed) for one due occurrence."""
    kind = alert_kind(action.type, schedule)
    scene = is_scene(action)
    nudge_id = f"occ-{occ_id}-r{rings}" if kind == "alarm" else f"occ-{occ_id}"
    p: dict[str, Any] = {
        "kind": kind,
        "occurrenceId": occ_id,
        "text": action.title,
        "scene": scene,
        "mood": "alert",
        "nudge": {"id": nudge_id, "kind": kind, "priority": 0},
    }
    if action.emoji:
        p["emoji"] = action.emoji
    elif kind == "alarm":
        p["emoji"] = "⏰"
    if action.notes:
        p["detail"] = action.notes
    if scene:
        p["alertStyle"] = action.alert_style if action.alert_style in SCENE_STYLES else "swing"
    return p


def reminder_line(payload: dict[str, Any], fallback: str = "⏰") -> str:
    """Title with its glyph in front ("💧 Drink water"), for notifications."""
    return f"{display_emoji(payload.get('emoji'), fallback)} {payload['text']}".strip()
