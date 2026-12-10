"""From a finished chat draft to the action it creates, and the next question to ask.
Ported from ai/intent/validate.ts."""

from __future__ import annotations

from buddy.clock import parse_iso, to_iso
from buddy.domain.actions.entities import ActionInput, AlertStyle
from buddy.domain.actions.input_ import parse_rule, schedule_at, schedule_every
from buddy.domain.actions.say import guess_emoji
from buddy.domain.chat.draft import ChatDraft, Slot, default_action
from buddy.errors import ValidationFailed

# Water and other "every N minutes" reminders pause at night, like the dashboard's default active hours.
NIGHT_PAUSE = ("08:00", "22:00")


def next_slot(d: ChatDraft) -> Slot | None:
    """The next thing to ask about, or None when the draft is complete. One question at a time."""
    if d.title_ref and d.attach_task_id is None and not d.title:
        return "title_ref"
    if not d.title and d.kind not in ("alarm", "water"):
        return "title"
    if d.day_options:
        return "day"
    if d.meridiem_options:
        return "meridiem"
    if d.kind in ("reminder", "alarm") and not d.due:
        return "when"
    # a plain task gets a time too, unless the user said it has none
    if d.kind == "task" and not due_of(d) and not d.no_time and d.attach_task_id is None:
        return "when"
    if d.past:
        return "when"
    if d.kind in ("interval", "water") and not d.interval_min:
        return "interval"
    return None


def due_of(d: ChatDraft) -> str | None:
    """A date-only draft ("by friday") is due at 9:00 that day, like the rest of the app."""
    if d.due:
        return d.due
    if d.day:
        return to_iso(parse_iso(f"{d.day}T09:00:00"))
    return None


def _title_of(d: ChatDraft, due: str | None) -> str:
    title = (d.title or "").strip()
    if not title:
        raise ValidationFailed("the draft has no title")
    if len(title) > 200:
        raise ValidationFailed("the title is too long")
    if d.kind in ("reminder", "alarm") and not due:
        raise ValidationFailed("the draft has no time")
    if d.kind in ("interval", "water") and not (d.interval_min and 1 <= d.interval_min <= 1440):
        raise ValidationFailed("the draft has no interval")
    return title


def to_action_input(d: ChatDraft) -> ActionInput:
    """Maps a finished draft to the action it creates. Raises when something required is missing."""
    if d.kind == "water" and not d.title:
        d.title = "Drink water"
    due = due_of(d)
    title = _title_of(d, due)
    emoji = d.emoji if d.emoji is not None else guess_emoji(title)
    action = d.action if d.action is not None else default_action(d.kind)
    style: AlertStyle = "swing" if action else "bubble"
    at = parse_iso(due) if due else None
    repeat = parse_rule(d.rrule)
    if d.kind == "water":
        return ActionInput("reminder", title, schedule_every(d.interval_min or 60, NIGHT_PAUSE), tags="health", emoji=emoji or "obj:bottle", alert_style=style)
    if d.kind == "interval":
        return ActionInput("reminder", title, schedule_every(d.interval_min or 60, NIGHT_PAUSE), emoji=emoji, alert_style=style)
    if d.kind == "alarm":
        # alarms ring whatever the hour: the user picked the time on purpose
        return ActionInput("alarm", title, schedule_at(at, repeat, 0) if at else None, emoji=emoji, alert_style="swing")
    if d.kind == "reminder":
        return ActionInput("reminder", title, schedule_at(at, repeat, 0) if at else None, emoji=emoji, alert_style=style)
    return ActionInput("task", title, schedule_at(at, repeat, 0 if d.remind else None) if at else None, emoji=emoji, alert_style=style)
