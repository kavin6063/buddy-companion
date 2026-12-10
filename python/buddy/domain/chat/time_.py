"""Lenient date parsing for model / user supplied strings (port of src/backend/ai/time.ts)."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from buddy.clock import now_local, parse_iso

WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
_WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
_MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"]


def wall(d: date, hour: int = 0, minute: int = 0) -> datetime:
    """A local wall-clock moment on day `d`; hours past 23 roll into the next day like JS setHours."""
    extra_days, rem = divmod(hour * 60 + minute, 24 * 60)
    base = d + timedelta(days=extra_days)
    h, m = divmod(rem, 60)
    return datetime(base.year, base.month, base.day, h, m).astimezone()


def add_days(dt: datetime, n: int) -> datetime:
    """`dt` moved `n` calendar days, keeping the wall-clock time (like JS setDate)."""
    return wall(dt.date() + timedelta(days=n), dt.hour, dt.minute)


def js_weekday(d: date) -> int:
    """JS Date.getDay(): Sunday = 0."""
    return (d.weekday() + 1) % 7


_ONES = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11,
    "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19,
}  # fmt: skip
_TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60}
_NUMBER_WORD = rf"(?:(?:{'|'.join(_TENS)})(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|{'|'.join(sorted(_ONES, key=len, reverse=True))})"
# "30 seconds", "5 mins", "2 hours", "3 days", "a week": every unit a duration can be given in.
DURATION_UNIT = r"(?:sec(?:ond)?s?|min(?:ute)?s?|h(?:ou)?rs?|hours?|days?|weeks?)"
_UNIT = DURATION_UNIT


def unit_ms(unit: str) -> int:
    """Milliseconds in one of the DURATION_UNIT words."""
    u = unit.lower()
    return 1000 if u.startswith("s") else 60_000 if u.startswith("m") else 3_600_000 if u.startswith("h") else 86_400_000 if u.startswith("d") else 604_800_000


_QTY = rf"(?:\d+(?:\.\d+)?|an?|half\s+an?|{_NUMBER_WORD})"
_RE_IN_DURATION = re.compile(rf"\b(?:in|after)\s+({_QTY})\s*({_UNIT})\b", re.I)
_RE_DURATION_AHEAD = re.compile(rf"\b({_QTY})\s*({_UNIT})\s+(?:from\s+now|later)\b", re.I)


def number_from_words(words: str) -> int | None:
    """ "five" → 5, "forty five" / "forty-five" → 45 (one to nineteen, and twenty to sixty with an optional ones word); None for anything else."""
    parts = re.split(r"[\s-]+", words.strip().lower())
    if len(parts) == 1:
        return _ONES.get(parts[0]) or _TENS.get(parts[0])
    if len(parts) == 2 and parts[0] in _TENS and parts[1] in _ONES and _ONES[parts[1]] < 10:
        return _TENS[parts[0]] + _ONES[parts[1]]
    return None


def canonical_relative(text: str) -> str:
    """Spoken durations in the one form the date scanners read: "in one minute", "after five minutes", "forty five minutes
    from now", "an hour later" → "in 1 minute", "in 5 minutes", "in 45 minutes", "in an hour"."""

    def canon(m: re.Match[str]) -> str:
        qty = m.group(1)
        n = number_from_words(qty)
        return f"in {qty if n is None else n} {m.group(2)}"

    return _RE_DURATION_AHEAD.sub(canon, _RE_IN_DURATION.sub(canon, text))


def _apply_time(d: datetime, h: int, m: int, ampm: str | None = None) -> datetime:
    if ampm == "pm" and h < 12:
        h += 12
    if ampm == "am" and h == 12:
        h = 0
    return wall(d.date(), h, m)


def parse_when(value: object, now: datetime | None = None) -> datetime | None:
    """Parses ISO strings and phrases like "tomorrow 9am", "in 2 hours", "friday at 17:30", "tonight"."""
    now = now or now_local()
    if value is None or value == "":
        return None
    s = str(value).strip().lower()
    if not s or s in ("null", "none"):
        return None
    s = canonical_relative(s)

    # ISO-ish: 2026-10-25 or 2026-10-25T09:00(:00)(Z)
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        raw = f"{s}T09:00:00" if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else s.upper().replace(" ", "T")
        try:
            return parse_iso(raw)
        except ValueError:
            return None

    rel = re.fullmatch(rf"in\s+(\d+|an?|half an?)\s*({DURATION_UNIT})", s)
    if rel:
        w = rel.group(1)
        n = 0.5 if w.startswith("half") else 1.0 if re.fullmatch(r"an?", w) else float(w)
        unit = rel.group(2)
        return now + timedelta(milliseconds=n * unit_ms(unit))

    d = now
    rest = s
    day_matched = False
    if rest.startswith("today"):
        rest = rest[5:]
        day_matched = True
    elif rest.startswith("tonight"):
        rest = rest[7:]
        d = _apply_time(d, 20, 0)
        day_matched = True
    elif rest.startswith("tomorrow"):
        rest = rest[8:]
        d = add_days(d, 1)
        d = _apply_time(d, 9, 0)
        day_matched = True
    else:
        wd = next((i for i, w2 in enumerate(WEEKDAYS) if rest.startswith(w2) or rest.startswith("next " + w2)), -1)
        if wd >= 0:
            rest = re.sub(r"^(next\s+)?\w+", "", rest, count=1)
            delta = (wd - js_weekday(d.date()) + 7) % 7
            if delta == 0:
                delta = 7
            d = _apply_time(add_days(d, delta), 9, 0)
            day_matched = True

    t = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", re.sub(r"^at\s+", "", rest.strip()))
    if t:
        d = _apply_time(d, int(t.group(1)), int(t.group(2) or 0), t.group(3))
        # bare time already passed today → tomorrow
        if not day_matched and d <= now:
            d = add_days(d, 1)
        return d
    if day_matched and not rest.strip():
        return d
    try:
        return parse_iso(str(value).strip())
    except ValueError:
        return None


def to_rrule(value: object) -> str | None:
    if not value:
        return None
    s = str(value).strip().lower()
    if not s or s in ("none", "null", "false"):
        return None
    if "freq=" in s:
        return re.sub(r"^RRULE:", "", str(value), flags=re.I).upper()
    if s.startswith("weekday"):
        return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
    if s.startswith("daily") or s == "every day":
        return "FREQ=DAILY"
    if s.startswith("weekly") or s == "every week":
        return "FREQ=WEEKLY"
    if s.startswith("monthly") or s == "every month":
        return "FREQ=MONTHLY"
    wd = next((i for i, w in enumerate(WEEKDAYS) if w in s), -1)
    if wd >= 0:
        return f"FREQ=WEEKLY;BYDAY={WEEKDAYS[wd][:2].upper()}"
    return None


def describe_when(d: datetime, now: datetime | None = None) -> str:
    """ "today at 6:00 PM", "tomorrow at 9:00 AM", "on Friday at 5:30 PM", "on 3 Nov at 10:00 AM". A time under two minutes
    away carries its seconds ("today at 2:50:43 PM"): that is what "in 30 seconds" means."""
    now = now or now_local()
    diff = (d.date() - now.date()).days
    h12 = d.hour % 12 or 12
    soon = 0 <= (d - now).total_seconds() < 120
    time = f"{h12}:{d.minute:02d}{f':{d.second:02d}' if soon else ''} {'AM' if d.hour < 12 else 'PM'}"
    if diff == 0:
        day = "today"
    elif diff == 1:
        day = "tomorrow"
    elif 1 < diff < 7:
        day = f"on {_WEEKDAY_NAMES[js_weekday(d.date())]}"
    else:
        day = f"on {d.day} {_MONTHS_SHORT[d.month - 1]}"
    return f"{day} at {time}"


def extract_every_minutes(text: str) -> int | None:
    """ "every 30 minutes" → 30, "every 2 hours" → 120, "every hour" → 60, "every half hour" → 30."""
    t = text.lower()
    if re.search(r"\bevery\s+half\s+(an\s+)?hour\b", t):
        return 30
    m = re.search(r"\bevery\s+(\d+(?:\.\d+)?|an?|one)?\s*(min(?:ute)?s?|hours?|hrs?|h)\b", t)
    if not m:
        return None
    g = m.group(1)
    n = 1.0 if not g or re.fullmatch(r"an?|one", g) else float(g)
    mins = n if m.group(2).startswith("m") else n * 60
    return int(mins + 0.5) if 1 <= mins <= 24 * 60 else None  # JS Math.round (half away from zero)
