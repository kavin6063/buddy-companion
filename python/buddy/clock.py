"""Time, in two shapes the whole backend agrees on.

The TypeScript backend stored every timestamp as JavaScript's ``toISOString()``:
millisecond precision, UTC, a ``Z`` suffix. The database is full of those strings
and SQL compares them lexicographically, so every value Python writes or compares
must use exactly that shape (`to_iso`). Inside the domain, datetimes are always
timezone-aware in local time, which keeps wall-clock maths (daily at 09:00) honest
across daylight-saving changes, matching how JS ``Date`` behaved.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Protocol


def to_iso(dt: datetime) -> str:
    """`dt` as JavaScript's toISOString(): milliseconds, UTC, 'Z'."""
    u = dt.astimezone(UTC)
    return f"{u.strftime('%Y-%m-%dT%H:%M:%S')}.{u.microsecond // 1000:03d}Z"


def parse_iso(s: str) -> datetime:
    """An ISO string (with or without zone) as a local-aware datetime."""
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        # legacy local stamps ("YYYY-MM-DDTHH:mm") mean local wall time
        return d.astimezone()
    return d.astimezone().astimezone()


def local(year: int, month: int, day: int, hour: int = 0, minute: int = 0) -> datetime:
    """A local wall-clock moment, aware. A time skipped by a DST jump lands just after it, like JS Date."""
    return datetime(year, month, day, hour, minute).astimezone()


def now_local() -> datetime:
    return datetime.now().astimezone()


def add_minutes(dt: datetime, minutes: float) -> datetime:
    return dt + timedelta(minutes=minutes)


class Clock(Protocol):
    """Injected wherever "now" matters, so tests freeze it."""

    def now(self) -> datetime: ...


class SystemClock:
    def now(self) -> datetime:
        return now_local()


class FrozenClock:
    """Test clock: starts where you put it, moves only when told."""

    def __init__(self, at: datetime) -> None:
        self._at = at

    def now(self) -> datetime:
        return self._at

    def set(self, at: datetime) -> None:
        self._at = at

    def advance(self, *, minutes: float = 0, seconds: float = 0) -> datetime:
        self._at += timedelta(minutes=minutes, seconds=seconds)
        return self._at
