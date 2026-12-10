"""The in-process event bus: the one way features hear about each other.

Publishing is synchronous and in-line (subscribers share the publisher's moment),
so services that mutate inside a transaction collect events first and publish
after commit. Subscribers are wired once at startup in main.py."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from buddy.clock import now_local, to_iso
from buddy.log import log


@dataclass
class BuddyEvent:
    """Mirrors the automation bus events the recipes engine consumes (shared/types/recipe)."""

    type: str
    payload: dict[str, Any]
    at: str = field(default_factory=lambda: to_iso(now_local()))

    def as_dict(self) -> dict[str, Any]:
        return {"type": self.type, "payload": self.payload, "at": self.at}


Subscriber = Callable[[BuddyEvent], None]


class EventBus:
    def __init__(self) -> None:
        self._subscribers: list[Subscriber] = []

    def subscribe(self, fn: Subscriber) -> Callable[[], None]:
        self._subscribers.append(fn)
        return lambda: self._subscribers.remove(fn)

    def publish(self, event: BuddyEvent) -> None:
        for fn in list(self._subscribers):
            try:
                fn(event)
            except Exception as e:
                log("server", level="error", where="event-bus", event=event.type, error=str(e))
