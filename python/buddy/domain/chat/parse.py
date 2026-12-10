"""From what the model understood about a new reminder, alarm or to-do (its kind, title and the time *as the
user said it*) to a draft, with the time resolved by the app's own rules: everyday phrases ("after lunch",
"end of the week"), repeats ("every monday" → RRULE) and the date parser (when.resolve_when)."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import NamedTuple

from buddy.clock import to_iso
from buddy.domain.chat.draft import ChatDraft, DraftKind, empty_draft
from buddy.domain.chat.time_ import js_weekday, to_rrule, wall
from buddy.domain.chat.when import WhenInfo, normalize_time, on_day, resolve_when

# Everyday times the date parser can't read ("after lunch", "before bed"); cut from titles, mapped by vague_time().
VAGUE_TIME = re.compile(
    r"\s*\b(?:(?:after|before|around|at|by|during)\s+(?:the\s+)?(?:lunch|dinner|breakfast|work|school|bed|bedtime)"
    r"|(?:(?:at|by)\s+)?(?:the\s+)?end of (?:the\s+)?(?:day|week|month)|(?:at\s+)?bed ?time|(?:by\s+)?eod|first thing(?: in the morning)?)\b",
    re.I,
)

# Clock hours for those phrases ([before, at/around, after]). Shown in the preview, so the user can correct them.
_VAGUE_HOURS: list[tuple[re.Pattern[str], tuple[int, int, int]]] = [
    (re.compile(r"breakfast|first thing", re.I), (7, 8, 9)),
    (re.compile(r"lunch", re.I), (12, 13, 14)),
    (re.compile(r"work", re.I), (8, 18, 18)),
    (re.compile(r"school", re.I), (7, 16, 16)),
    (re.compile(r"dinner", re.I), (18, 19, 20)),
    (re.compile(r"bed", re.I), (22, 22, 22)),
    (re.compile(r"end of (?:the\s+)?(?:day|week|month)|eod", re.I), (17, 17, 17)),
]


def vague_time(phrase: str, now: datetime, day: str | None = None) -> datetime | None:
    """ "after lunch" → today 14:00 (tomorrow if that's gone); "end of the week" → Friday 17:00. `day` pins the date."""
    hit = next((hours for pattern, hours in _VAGUE_HOURS if pattern.search(phrase)), None)
    if hit is None:
        return None
    before, at, after = hit
    hour = before if re.search(r"\bbefore\b", phrase, re.I) else after if re.search(r"\bafter\b", phrase, re.I) else at
    if day:
        y, m, dd = (int(x) for x in day.split("-"))
        base = date(y, m, dd)
    else:
        base = now.date()
        if re.search(r"end of (?:the\s+)?week", phrase, re.I):
            base = base + timedelta(days=(5 - js_weekday(base) + 7) % 7)
        if re.search(r"end of (?:the\s+)?month", phrase, re.I):
            nxt = base.replace(day=1)
            nxt = nxt.replace(year=nxt.year + 1, month=1) if nxt.month == 12 else nxt.replace(month=nxt.month + 1)
            base = nxt - timedelta(days=1)
    d = wall(base, hour, 0)
    if not day and d <= now:
        d = wall(base + timedelta(days=1), hour, 0)
    return d


_REPEAT = re.compile(
    r"\b(?:every|each)\s+(day|morning|evening|night|weekday|weekend|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b"
    r"|\b(daily|weekly|monthly|on weekdays|weekdays|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b",
    re.I,
)


class Repeat(NamedTuple):
    rule: str | None
    span: str | None


def repeat_rule(text: str) -> Repeat:
    """ "every monday" → FREQ=WEEKLY;BYDAY=MO; "every morning" → daily."""
    m = _REPEAT.search(text)
    if not m:
        return Repeat(None, None)
    word = (m.group(1) if m.group(1) is not None else m.group(2) or "").lower()
    word = re.sub(r"^on ", "", word, count=1)
    word = re.sub(r"s$", "", word, count=1)
    if re.fullmatch(r"day|morning|evening|night|daily", word):
        rule: str | None = "FREQ=DAILY"
    elif word == "weekend":
        rule = "FREQ=WEEKLY;BYDAY=SA,SU"
    else:
        rule = to_rrule("weekly" if word == "week" else "monthly" if word == "month" else word)
    return Repeat(rule, m.group(0))


def apply_when(d: ChatDraft, w: WhenInfo) -> None:
    """Copies the time understanding into the draft (used for first parse and for answers)."""
    if w.meridiem:
        day = d.day if d.day and not w.has_day else None
        d.meridiem_options = [to_iso(on_day(day, x) if day else x) for x in w.meridiem]
        d.due = None
        d.past = False
    elif w.date:
        # "on friday" earlier + "3pm" now → friday at 3pm
        d.due = to_iso(on_day(d.day, w.date) if d.day and not w.has_day else w.date)
        d.past = w.past and not d.rrule
        d.meridiem_options = None
        d.day = None
        d.day_options = [to_iso(x) for x in w.day_choice] if w.day_choice else None
    elif w.day:
        d.day = w.day


def _keep(span: str) -> str:
    """ "every monday at 9" → "monday at 9" for the date parser; "every morning" → "in the morning"; "every day" → ""."""
    s = re.sub(r"^(?:every|each)\s+", "", span, count=1, flags=re.I)
    return re.sub(
        r"^(day|morning|evening|night|week|month|daily|weekly|monthly|weekdays?|weekend)$",
        lambda m: f"in the {m.group(0)}" if re.search(r"morning|evening|night", m.group(0), re.I) else "",
        s,
        flags=re.I,
    )


def _words(s: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", s.lower()))


def _subject(title: str, when: str, now: datetime) -> str:
    """The title without the time: the time belongs in `when`. "Call mom tomorrow at 9am" → "Call mom"; a title that
    only repeats the time ("One minute" for "in one minute") is no title, so the draft asks what it's about."""
    t = re.sub(r"\s+", " ", title).strip(" .,!")
    spans = resolve_when(normalize_time(t), now).spans if t else []
    if spans:
        t = normalize_time(t)
        for span in spans:
            t = t.replace(span, " ")
        t = re.sub(r"\s+", " ", t).strip(" .,!")
    if not _words(t) or (when and _words(t) <= _words(when) | _words(normalize_time(when))):
        return ""
    return t


def draft_from_slots(
    kind: DraftKind,
    *,
    title: str | None,
    when: str | None,
    repeat: str | None,
    every_minutes: int | None,
    now: datetime,
    emoji: str | None = None,
    source: str = "",
) -> ChatDraft:
    """A draft from what the model understood: the kind, the title and the time as the user *said* it.
    The phrases are resolved here, by the same rules as everywhere else in the app, never by the model:
    "tomorrow 9am" / "in 30 seconds" / "after lunch" → a due moment, "every monday" → an RRULE. Ambiguity
    (6 am or 6 pm? which day, just after midnight?) and times already gone are kept for the draft to ask about."""
    if kind in ("water", "interval") and not every_minutes and when:
        # a time but no interval: "drink water in 2 minutes" is once, not every N minutes
        title = title or ("Drink water" if kind == "water" else None)
        kind = "reminder"
    d = empty_draft(kind, source)
    d.emoji = emoji
    if kind in ("water", "interval"):
        d.interval_min = every_minutes if every_minutes and 1 <= every_minutes <= 1440 else None
    else:
        phrase = normalize_time((when or "").strip())
        rep = repeat_rule(normalize_time(repeat)) if repeat else Repeat(None, None)
        if rep.rule and rep.span:
            d.rrule = rep.rule
            # "every monday" + "at 9" → "monday at 9": the first one is anchored on the repeat's own day
            phrase = f"{_keep(rep.span)} {phrase}".strip()
        vm = VAGUE_TIME.search(phrase)
        vague = vm.group(0) if vm else None
        plain = re.sub(r"\s+", " ", phrase.replace(vague, " ", 1)).strip() if vague else phrase
        if plain:
            apply_when(d, resolve_when(plain, now))
        at = vague_time(vague, now, d.day) if vague and not d.due and not d.meridiem_options else None
        if at:
            d.due = to_iso(at)
            d.day = None
            d.past = at <= now and not d.rrule
    clean = _subject(title or "", when or "", now)
    if kind == "water":
        d.title = clean or "Drink water"
    elif kind == "alarm":
        d.title = (clean[0].upper() + clean[1:]) if clean else "Alarm"
    else:
        d.title = (clean[0].upper() + clean[1:]) if clean else None
    return d
