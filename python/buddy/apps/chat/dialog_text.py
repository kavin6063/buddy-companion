"""What the buddy says about a chat draft: summaries, confirmations and follow-up
questions. Ported from ai/intent/dialogText.ts."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import TypedDict

from buddy.clock import parse_iso, to_iso
from buddy.domain.actions.describe import repeat_label
from buddy.domain.actions.input_ import parse_rule, schedule_at
from buddy.domain.chat.draft import ChatDraft, Choice, Slot
from buddy.domain.chat.time_ import describe_when
from buddy.domain.chat.validate import due_of


class Question(TypedDict):
    text: str
    choices: list[Choice]


def _lower(s: str) -> str:
    return s[:1].lower() + s[1:]


def every_text(minutes: int) -> str:
    if minutes % 60 == 0:
        return "hour" if minutes == 60 else f"{minutes // 60} hours"
    return f"{minutes} minutes"


def _repeat_text(rule: str | None, due: str | None) -> str:
    r = parse_rule(rule)
    if r is None:
        return ""
    anchor = parse_iso(due) if due else None
    label = repeat_label(schedule_at(anchor, r, 0)) if anchor else repeat_label(schedule_at(datetime.now().astimezone(), r, 0))
    return f" (repeats {label})"


def draft_summary(d: ChatDraft, now: datetime) -> str:
    """One line describing what will be created, used in previews and confirmations."""
    due = due_of(d)
    when = f" {describe_when(parse_iso(due), now)}" if due else ""
    if d.kind == "alarm":
        head = "an alarm" if d.title in (None, "Alarm") else f"a “{d.title}” alarm"
        return f"{head}{when}{_repeat_text(d.rrule, due)}"
    if d.kind == "water":
        return f"a water reminder every {every_text(d.interval_min or 0)}"
    if d.kind == "interval":
        return f"a reminder to {_lower(d.title or '')} every {every_text(d.interval_min or 0)}"
    if d.kind == "reminder":
        return f"a reminder to {_lower(d.title or '')}{when}{_repeat_text(d.rrule, due)}"
    tail = f", due{when}" if due else ""
    return f"“{d.title}” on your list{tail}{_repeat_text(d.rrule, due)}"


def confirmation(d: ChatDraft, now: datetime) -> str:
    """What the buddy says once the draft became a task (only called on complete drafts)."""
    due = due_of(d)
    when = describe_when(parse_iso(due), now) if due else ""
    if d.attach_task_id is not None:
        return f"Done! I'll remind you about “{d.title}” {when} ⏰"
    if d.kind == "alarm":
        head = "Alarm" if d.title in (None, "Alarm") else f"“{d.title}” alarm"
        return f"⏰ {head} set for {when}{_repeat_text(d.rrule, due)}."
    if d.kind == "water":
        return f"Got it! I'll swing by with water every {every_text(d.interval_min or 0)} 💧"
    if d.kind == "interval":
        return f"Got it! I'll remind you to {_lower(d.title or '')} every {every_text(d.interval_min or 0)} 🔁"
    if d.kind == "reminder":
        return f"Got it! I'll remind you to {_lower(d.title or '')} {when} ⏰{_repeat_text(d.rrule, due)}"
    tail = f" (due {when})" if due else ""
    return f"Added “{d.title}” to your list ✅{tail}"


def when_label(d: datetime, now: datetime) -> str:
    s = describe_when(d, now)
    return s[:1].upper() + s[1:]


def _at_choice(o: datetime, now: datetime) -> Choice:
    return {"label": when_label(o, now), "value": f"at:{to_iso(o)}"}


def _when_question(d: ChatDraft, due: str | None, now: datetime) -> Question:
    lead = f"{when_label(parse_iso(due), now)} has already passed. " if d.past and due else ""
    ask = "What time should the alarm ring?" if d.kind == "alarm" else "What time?" if d.day else "When is it due?" if d.kind == "task" else "When should I remind you?"

    def at(h: int, day_offset: int = 0) -> datetime:
        base = parse_iso(f"{d.day}T00:00:00") if d.day else now
        local = base.astimezone() + timedelta(days=day_offset)
        return local.replace(hour=h, minute=0, second=0, microsecond=0)

    if d.day:
        cands = [at(9), at(12), at(18)]
    else:
        evening = at(18) if at(18) > now else at(18, 1)
        cands = [now + timedelta(hours=1), evening, at(7 if d.kind == "alarm" else 9, 1)]
    choices: list[Choice] = []
    for i, c in enumerate(cands):
        if not d.day and i == 0:
            choices.append({"label": "In 1 hour", "value": f"at:{to_iso(c)}"})
        else:
            choices.append(_at_choice(c, now))
    if d.kind == "task":
        choices.append({"label": NO_TIME_LABEL, "value": "notime:"})  # a to-do doesn't have to have a time
    return {"text": lead + ask, "choices": choices}


NO_TIME_LABEL = "No time"
OpenTasks = Callable[[], list[tuple[int, str]]]


def question(d: ChatDraft, slot: Slot, now: datetime, open_tasks: OpenTasks) -> Question:
    """The follow-up question for a missing slot, with its quick-reply chips."""
    due = due_of(d)
    if slot == "title_ref":
        open_ = open_tasks()[:3]
        if not open_:
            tail = f" {describe_when(parse_iso(due), now)}" if due else ""
            return {"text": f"What should I remind you about{tail}?", "choices": []}
        return {"text": "Which task should I remind you about?", "choices": [{"label": t, "value": f"task:{i}"} for i, t in open_]}
    if slot == "title":
        if d.kind == "task":
            return {"text": "Sure! What's the task?", "choices": []}
        if d.kind == "interval":
            return {"text": f"What should I remind you to do every {every_text(d.interval_min or 60)}?", "choices": []}
        tail = f" {describe_when(parse_iso(due), now)}" if due else ""
        return {"text": f"What should I remind you about{tail}?", "choices": []}
    if slot == "day":
        opts = [parse_iso(s) for s in (d.day_options or [])]
        return {"text": "Just checking, since it's after midnight: which day did you mean?", "choices": [_at_choice(o, now) for o in opts]}
    if slot == "meridiem":
        opts = sorted((parse_iso(s) for s in (d.meridiem_options or [])), key=lambda x: x.astimezone().hour)

        def t(x: datetime) -> str:
            local = x.astimezone()
            h = local.hour % 12 or 12
            return f"{h}:{local.minute:02d} {'AM' if local.hour < 12 else 'PM'}"

        am, pm = opts[0], opts[-1]
        return {"text": f"Is that {t(am)} or {t(pm)}?", "choices": [_at_choice(parse_iso(s), now) for s in (d.meridiem_options or [])]}
    if slot == "when":
        return _when_question(d, due, now)
    return {"text": "How often?", "choices": [{"label": f"Every {every_text(m)}", "value": f"every:{m}"} for m in (30, 60, 120)]}
