"""Pure edits to a chat draft: the user's answer or change as the model understood it (slots, with times still
in the user's words), a chip, or the preview card's form. Times are resolved here by the app's own rules.

No DB access here; the dialog layer loads and saves the draft around these."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import TypedDict

from buddy.clock import parse_iso, to_iso
from buddy.domain.chat.draft import ChatDraft
from buddy.domain.chat.parse import VAGUE_TIME, apply_when, repeat_rule, vague_time
from buddy.domain.chat.when import WhenInfo, local_day, normalize_time, on_day, resolve_when


class DraftPatch(TypedDict, total=False):
    """The preview card's form edits (TS Partial<Pick<ChatDraft, ...>>)."""

    title: str | None
    due: str | None
    rrule: str | None
    interval_min: int | None
    remind: bool
    emoji: str | None
    action: bool


class SplitChoice(TypedDict):
    kind: str
    value: str


def split_choice(value: str) -> SplitChoice:
    """Splits a chip value like "at:2025-01-01T10:00" into its kind and value."""
    i = value.find(":")
    return {"kind": value[:i], "value": value[i + 1 :]}


def set_due(d: ChatDraft, iso: str, now: datetime) -> None:
    d.due = iso
    d.day = None
    d.meridiem_options = None
    d.day_options = None
    d.past = parse_iso(iso) <= now and not d.rrule


def _fill_day(d: ChatDraft, answer: str, now: datetime) -> bool:
    opts = d.day_options or []
    today = opts[0] if len(opts) > 0 else None
    tomorrow = opts[1] if len(opts) > 1 else None
    if re.search(r"\b(today|tonight|later)\b", answer, re.I) and today is not None:
        set_due(d, today, now)
    elif re.search(r"\btomorrow\b", answer, re.I) and tomorrow is not None:
        set_due(d, tomorrow, now)
    else:
        return False
    return True


def _fill_meridiem(d: ChatDraft, answer: str, w: WhenInfo, now: datetime) -> bool:
    opts = [parse_iso(s) for s in d.meridiem_options or []]
    if re.search(r"\b(am|morning)\b", answer, re.I):
        pick = next((o for o in opts if o.hour < 12), None)
    elif re.search(r"\b(pm|evening|afternoon|night|tonight)\b", answer, re.I):
        pick = next((o for o in opts if o.hour >= 12), None)
    else:
        pick = None
    if pick:
        set_due(d, to_iso(pick), now)
        return True
    if w.date:
        # a full time like "5:30 pm": keep the day we already had
        set_due(d, to_iso(w.date if w.has_day else on_day(local_day(opts[0]), w.date)), now)
        return True
    return False


@dataclass(frozen=True)
class Answer:
    """What the user said about the open draft, as the model read it: only the fields they changed are set."""

    title: str = ""
    when: str = ""
    repeat: str = ""
    no_repeat: bool = False
    every_minutes: int | None = None
    no_time: bool = False


def _set_when(d: ChatDraft, phrase: str, now: datetime) -> bool:
    """A time phrase for the draft. Answers the open am/pm or which-day question first; "make it 5:30" keeps the day."""
    w = resolve_when(phrase, now)
    if d.day_options and _fill_day(d, phrase, now):
        return True
    if d.meridiem_options and _fill_meridiem(d, phrase, w, now):
        return True
    if w.date or w.meridiem or w.day:
        if d.due and not w.has_day:
            d.day = local_day(parse_iso(d.due))
        apply_when(d, w)
        return True
    vm = VAGUE_TIME.search(phrase)
    at = vague_time(vm.group(0), now, d.day) if vm else None
    if at is not None:
        set_due(d, to_iso(at), now)
        return True
    return False


def apply_answer(d: ChatDraft, a: Answer, now: datetime) -> list[str]:
    """Applies the answer; returns what couldn't be used (a time the rules can't read), empty when all of it fit."""
    unread: list[str] = []
    timed = d.kind not in ("interval", "water")
    if a.title:
        d.title = a.title[0].upper() + a.title[1:]
        d.title_ref = False
    if a.no_time and d.kind == "task":
        d.due, d.day, d.rrule, d.meridiem_options, d.day_options, d.past = None, None, None, None, None, False
        d.no_time = True
    elif a.when and timed and not _set_when(d, a.when, now):
        unread.append(a.when)
    if a.no_repeat:
        d.rrule = None
    elif a.repeat and timed:
        rule = repeat_rule(normalize_time(a.repeat)).rule
        if rule:
            d.rrule = rule
            d.past = False
        else:
            unread.append(a.repeat)
    if a.every_minutes and not timed:
        d.interval_min = a.every_minutes
    return unread


def apply_patch(d: ChatDraft, patch: DraftPatch, now: datetime) -> None:
    """Applies the preview card's form edits and resets the question budget."""
    if "title" in patch:
        title = patch["title"]
        d.title = (title or "").strip() or None
        d.title_ref = False
    if "due" in patch:
        due = patch["due"]
        if due:
            set_due(d, due, now)
        else:
            d.due = None
            d.day = None
            d.no_time = d.kind == "task"  # clearing the time on the card means "no time", not "ask me again"
    if "rrule" in patch:
        d.rrule = patch["rrule"]
    if "interval_min" in patch:
        d.interval_min = patch["interval_min"]
    if "remind" in patch:
        d.remind = patch["remind"]
    if "emoji" in patch:
        d.emoji = patch["emoji"]
    if "action" in patch:
        d.action = patch["action"]
    d.asked = 0
