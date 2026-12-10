from __future__ import annotations

import os
import time
from collections.abc import Iterator
from datetime import datetime

import pytest

from buddy.apps.actions.service import ActionsService
from buddy.clock import FrozenClock, local
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.migrations import migrate


@pytest.fixture
def ny_tz() -> Iterator[None]:
    """Runs a test in New York so daylight-saving changes really happen."""
    before = os.environ.get("TZ")
    os.environ["TZ"] = "America/New_York"
    time.tzset()
    yield
    if before is None:
        os.environ.pop("TZ", None)
    else:
        os.environ["TZ"] = before
    time.tzset()


@pytest.fixture
def db() -> Iterator[Database]:
    d = Database(":memory:")
    migrate(d)
    yield d
    d.close()


T0: datetime = local(2026, 10, 24, 10)


@pytest.fixture
def clock() -> FrozenClock:
    return FrozenClock(T0)


@pytest.fixture
def bus() -> EventBus:
    return EventBus()


@pytest.fixture
def events(bus: EventBus) -> list[BuddyEvent]:
    seen: list[BuddyEvent] = []
    bus.subscribe(seen.append)
    return seen


@pytest.fixture
def service(db: Database, bus: EventBus, clock: FrozenClock) -> ActionsService:
    return ActionsService(db, bus, clock)
