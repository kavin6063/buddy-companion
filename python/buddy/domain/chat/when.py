"""Turns the time part of a request into a date, and says when it's ambiguous instead of guessing.

Port of src/backend/ai/intent/when.ts. The TypeScript used chrono-node; here the date
scanning is hand rolled, pinned to chrono's observed behaviour (certainty flags, matched
spans, forward-date rolling) so the WhenInfo contract is identical."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from buddy.clock import now_local
from buddy.domain.chat.time_ import DURATION_UNIT, add_days, canonical_relative, js_weekday, wall

_NUMS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
_NUMW = "|".join(_NUMS)
_MINS = {"fifteen": "15", "thirty": "30", "forty five": "45", "forty-five": "45"}


def _num(w: str) -> int:
    return int(w) if w.isdigit() else _NUMS.index(w.lower()) + 1


def normalize_time(text: str) -> str:
    """Rewrites spoken forms the date scanner misses: "five in the evening" → "5 pm", "alarm for 5" → "alarm at 5",
    "in one minute" / "two hours from now" → "in 1 minute" / "in 2 hours"."""
    s = canonical_relative(text)
    s = re.sub(r"\ba\.m\.?(?=\s|$)", "am", s, flags=re.I)
    s = re.sub(r"\bp\.m\.?(?=\s|$)", "pm", s, flags=re.I)
    s = re.sub(rf"\bhalf past ({_NUMW}|\d{{1,2}})\b", lambda m: f"{_num(m.group(1))}:30", s, flags=re.I)
    s = re.sub(rf"\bquarter past ({_NUMW}|\d{{1,2}})\b", lambda m: f"{_num(m.group(1))}:15", s, flags=re.I)
    s = re.sub(rf"\bquarter to ({_NUMW}|\d{{1,2}})\b", lambda m: f"{((_num(m.group(1)) + 10) % 12) + 1}:45", s, flags=re.I)
    s = re.sub(
        rf"\b({_NUMW})[\s-](fifteen|thirty|forty[\s-]five)\b",
        lambda m: f"{_num(m.group(1))}:{_MINS[m.group(2).lower().replace('-', ' ', 1)]}",
        s,
        flags=re.I,
    )
    # number words used as a clock time
    s = re.sub(rf"\b(at|for|by|around|until|till|about)\s+({_NUMW})\b", lambda m: f"{m.group(1)} {_num(m.group(2))}", s, flags=re.I)
    s = re.sub(rf"\b({_NUMW})(?=\s*(?:o'?clock|am\b|pm\b|in the|at night|tonight))", lambda m: str(_num(m.group(0))), s, flags=re.I)
    s = re.sub(r"\b(\d{1,2}(?::\d{2})?)\s*o'?clock\b", r"\1", s, flags=re.I)
    s = re.sub(r"\b(\d{1,2}(?::\d{2})?)\s*(?:in the (?:evening|afternoon)|at night)\b", r"\1 pm", s, flags=re.I)
    s = re.sub(r"\b(\d{1,2}(?::\d{2})?)\s*in the morning\b", r"\1 am", s, flags=re.I)
    # "an alarm for 5" → "at 5", but leave "for 5 minutes" alone
    s = re.sub(r"\bfor\s+(\d{1,2}(?::\d{2})?)(?!\s*(?:min|hour|hr|h\b|day|week|month|sec|%|\d|[a-z]{3,}))", r"at \1", s, flags=re.I)
    return re.sub(r"\s+", " ", s).strip()


@dataclass
class WhenInfo:
    # Unambiguous time.
    date: datetime | None = None
    # A day was named but no time ("on friday"), "YYYY-MM-DD".
    day: str | None = None
    # "at 5" → [5 AM, 5 PM] in order of which comes first.
    meridiem: list[datetime] | None = None
    # "tomorrow" said in the small hours: [later today, tomorrow].
    day_choice: list[datetime] | None = None
    # The words named a day (today, friday, oct 25…), not just a clock time.
    has_day: bool = False
    # An explicit time that is already over ("today at 9am" at 10am).
    past: bool = False
    # The words that described the time (in normalized text), so titles can drop them.
    spans: list[str] = field(default_factory=list)


# Defaults for a part of the day said without a clock time.
_PART_OF_DAY = {"morning": 9, "afternoon": 15, "evening": 18, "tonight": 20, "night": 20}


def local_day(d: datetime) -> str:
    return d.strftime("%Y-%m-%d")


def on_day(day: str, time: datetime) -> datetime:
    """A "YYYY-MM-DD" day at the clock time of `time`."""
    y, m, dd = (int(x) for x in day.split("-"))
    return wall(date(y, m, dd), time.hour, time.minute)


# --- the hand-rolled chrono replacement ------------------------------------------------------

_WEEKDAY_RE = r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun"
_WEEKDAY_INDEX = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}
_MONTH_RE = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)
_MONTH_INDEX = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}

_RE_REL = re.compile(rf"\bin\s+(\d+(?:\.\d+)?|an?|half\s+an?)\s*({DURATION_UNIT})\b", re.I)
_RE_ISO = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?\b")
_RE_DAT = re.compile(r"\bday after tomorrow\b", re.I)
_RE_MONTH_DAY = re.compile(rf"\b({_MONTH_RE})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?\b", re.I)
_RE_DAY_MONTH = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({_MONTH_RE})\b", re.I)
_RE_NEXT_WEEK = re.compile(r"\bnext week\b", re.I)
_RE_DAYWORD = re.compile(rf"\b(today|tonight|tomorrow|(?:(?:this|next)\s+)?(?:{_WEEKDAY_RE}))\b", re.I)
_RE_POD = re.compile(r"\b(?:this\s+)?(morning|afternoon|evening|night)\b", re.I)
_RE_CLOCK_AMPM = re.compile(r"\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b", re.I)
_RE_CLOCK_COLON = re.compile(r"\b(?:at\s+)?(\d{1,2}):(\d{2})\b")
_RE_CLOCK_NOON = re.compile(r"\b(?:at\s+)?(noon|midnight)\b", re.I)
_RE_CLOCK_AT = re.compile(r"\bat\s+(\d{1,2})\b", re.I)
_RE_GAP = re.compile(r"[\s,]*(?:at\s+|on\s+)?", re.I)


@dataclass
class _Comp:
    start: int
    end: int
    prio: int
    day: date | None = None  # a named day
    hour: int | None = None  # a clock time
    minute: int = 0
    mer_certain: bool = False
    tonight: bool = False
    rel: datetime | None = None  # "in 20 minutes": the fully resolved moment


@dataclass
class _Result:
    span: str
    day_known: bool
    day_date: date
    hour: int | None
    minute: int
    mer_certain: bool
    resolved: datetime


def _rel_comp(m: re.Match[str], now: datetime) -> _Comp | None:
    w = m.group(1).lower()
    n = 0.5 if w.startswith("half") else 1.0 if re.fullmatch(r"an?", w) else float(w)
    unit = m.group(2).lower()
    if unit.startswith(("s", "m", "h")):
        at = now + timedelta(seconds=n * (1 if unit.startswith("s") else 60 if unit.startswith("m") else 3600))
        return _Comp(m.start(), m.end(), 0, day=at.date(), hour=at.hour, minute=at.minute, mer_certain=True, rel=at)
    days = n if unit.startswith("d") else n * 7
    return _Comp(m.start(), m.end(), 0, day=(now + timedelta(days=days)).date())


def _dayword_comp(m: re.Match[str], now: datetime) -> _Comp:
    word = m.group(1).lower()
    if word == "today":
        return _Comp(m.start(), m.end(), 5, day=now.date())
    if word == "tonight":
        return _Comp(m.start(), m.end(), 5, day=now.date(), tonight=True)
    if word == "tomorrow":
        return _Comp(m.start(), m.end(), 5, day=now.date() + timedelta(days=1))
    has_next = word.startswith("next ")
    wd = _WEEKDAY_INDEX[re.sub(r"^(?:this|next)\s+", "", word)[:3]]
    delta = (wd - js_weekday(now.date())) % 7
    if has_next and delta == 0:
        delta = 7
    return _Comp(m.start(), m.end(), 5, day=now.date() + timedelta(days=delta))


def _month_comp(m: re.Match[str], month_group: int, day_group: int, now: datetime) -> _Comp | None:
    month = _MONTH_INDEX[m.group(month_group).lower()[:3]]
    day_n = int(m.group(day_group))
    try:
        d = date(now.year, month, day_n)
    except ValueError:
        return None
    if d < now.date():
        d = date(now.year + 1, month, day_n)
    return _Comp(m.start(), m.end(), 3, day=d)


def _clock_comp(m: re.Match[str], form: str) -> _Comp | None:
    if form == "noon":
        h = 12 if m.group(1).lower() == "noon" else 0
        return _Comp(m.start(), m.end(), 8, hour=h, minute=0)
    h = int(m.group(1))
    if form == "ampm":
        mi = int(m.group(2) or 0)
        if not 1 <= h <= 12 or mi > 59:
            return None
        ampm = m.group(3).lower()
        if ampm == "pm" and h < 12:
            h += 12
        if ampm == "am" and h == 12:
            h = 0
        return _Comp(m.start(), m.end(), 8, hour=h, minute=mi, mer_certain=True)
    if form == "colon":
        mi = int(m.group(2))
        if h > 23 or mi > 59:
            return None
        return _Comp(m.start(), m.end(), 8, hour=h, minute=mi)
    return _Comp(m.start(), m.end(), 8, hour=h) if h <= 23 else None  # "at 5"


def _components(norm: str, now: datetime) -> list[_Comp]:
    comps: list[_Comp] = []
    for m in _RE_REL.finditer(norm):
        c = _rel_comp(m, now)
        if c:
            comps.append(c)
    for m in _RE_ISO.finditer(norm):
        try:
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            continue
        if m.group(4):
            comps.append(_Comp(m.start(), m.end(), 1, day=d, hour=int(m.group(4)), minute=int(m.group(5)), mer_certain=True))
        else:
            comps.append(_Comp(m.start(), m.end(), 1, day=d))
    for m in _RE_DAT.finditer(norm):
        comps.append(_Comp(m.start(), m.end(), 2, day=now.date() + timedelta(days=2)))
    for pattern, mg, dg in ((_RE_MONTH_DAY, 1, 2), (_RE_DAY_MONTH, 2, 1)):
        for m in pattern.finditer(norm):
            c = _month_comp(m, mg, dg, now)
            if c:
                comps.append(c)
    for m in _RE_NEXT_WEEK.finditer(norm):
        comps.append(_Comp(m.start(), m.end(), 4, day=now.date() + timedelta(days=7)))
    for m in _RE_DAYWORD.finditer(norm):
        comps.append(_dayword_comp(m, now))
    for m in _RE_POD.finditer(norm):
        comps.append(_Comp(m.start(), m.end(), 6))
    for pattern, form in ((_RE_CLOCK_AMPM, "ampm"), (_RE_CLOCK_COLON, "colon"), (_RE_CLOCK_NOON, "noon"), (_RE_CLOCK_AT, "at")):
        for m in pattern.finditer(norm):
            c = _clock_comp(m, form)
            if c:
                comps.append(c)
    # longest match at each position wins ("day after tomorrow" over "tomorrow", "at 5:30" over "at 5")
    comps.sort(key=lambda c: (c.start, c.start - c.end, c.prio))
    picked: list[_Comp] = []
    for c in comps:
        if not picked or c.start >= picked[-1].end:
            picked.append(c)
    return picked


def _chain(comps: list[_Comp], norm: str) -> list[list[_Comp]]:
    """Groups adjacent components ("tomorrow" + "at 9am") the way chrono merged them into one result."""
    chains: list[list[_Comp]] = []
    for c in comps:
        if chains and _RE_GAP.fullmatch(norm, chains[-1][-1].end, c.start):
            chains[-1].append(c)
        else:
            chains.append([c])
    return chains


def _resolve_chain(chain: list[_Comp], norm: str, now: datetime) -> _Result:
    span = norm[chain[0].start : chain[-1].end]
    rel = next((c for c in chain if c.rel is not None), None)
    if rel is not None and rel.rel is not None:
        return _Result(span, True, rel.rel.date(), rel.hour, rel.minute, True, rel.rel)
    day_comp = next((c for c in chain if c.day is not None), None)
    time_comp = next((c for c in chain if c.hour is not None), None)
    day_known = day_comp is not None
    day_date = day_comp.day if day_comp is not None and day_comp.day is not None else now.date()
    if time_comp is None:
        return _Result(span, day_known, day_date, None, 0, False, wall(day_date, 12))
    hour, minute, mer = time_comp.hour or 0, time_comp.minute, time_comp.mer_certain
    if any(c.tonight for c in chain) and not mer and 1 <= hour <= 11:
        hour += 12  # "tonight at 9" means 9 PM
    resolved = wall(day_date, hour, minute)
    if not day_known and resolved < now:
        resolved = add_days(resolved, 1)  # chrono's forwardDate: an implied day rolls past times forward
    return _Result(span, day_known, day_date, hour, minute, mer, resolved)


def resolve_when(text: str, now: datetime | None = None) -> WhenInfo:
    now = now or now_local()
    norm = normalize_time(text)
    info = WhenInfo()
    results = [_resolve_chain(chain, norm, now) for chain in _chain(_components(norm, now), norm)]
    if not results:
        return info
    info.spans = [r.span for r in results]
    r = next((x for x in results if x.hour is not None), results[0])
    day_known = r.day_known
    info.has_day = day_known

    if r.hour is None:
        pod = re.search(r"\b(morning|afternoon|evening|tonight|night)\b", norm.lower())
        if pod:
            base = wall(r.day_date if day_known else now.date(), _PART_OF_DAY[pod.group(1)], 0)
            if not day_known and base <= now:
                base = add_days(base, 1)
            info.date = base
        elif day_known:
            info.day = local_day(wall(r.day_date, 12))
        return info

    hour, minute = r.hour, r.minute
    said = r.span.lower()
    meridiem_known = r.mer_certain or bool(re.search(r"\b(noon|midnight|tonight)\b", said)) or bool(re.search(r"\b0\d:\d\d\b", said)) or hour == 0 or hour > 12
    if not meridiem_known and 1 <= hour <= 12:
        cands: list[datetime] = []
        for h in (hour % 12, (hour % 12) + 12):
            x = wall(r.day_date if day_known else now.date(), h, minute)
            if not day_known and x <= now:
                x = add_days(x, 1)
            cands.append(x)
        info.meridiem = sorted(cands)
        return info

    d = r.resolved
    info.date = d
    if d <= now:
        info.past = True
    if now.hour < 4 and re.search(r"\btomorrow\b", said):
        today = add_days(d, -1)
        if today > now:
            info.day_choice = [today, d]
    return info
