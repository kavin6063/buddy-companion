"""The companion services end to end over an in-memory database and a recording hub:
the gatekeeper's door, DND (on/off/expiry/queue effects), the briefing's
shown-only-once rule, ambient lines and the instant commands (ported from
tests/backend/commands/quick.test.ts and the DND store/briefing suites)."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from typing import Any

import pytest

from buddy.apps.companion.briefing import BriefingService
from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService
from buddy.apps.companion.presence import PresenceService, parse_slash
from buddy.domain.lines.ambient import logical_day_key
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.companion import BriefingRepo, DndLogRepo, NudgeLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo


class RecordingHub:
    def __init__(self) -> None:
        self.sent: list[tuple[str, Any]] = []

    def post(self, type_: str, payload: Any) -> None:
        self.sent.append((type_, payload))

    def of(self, type_: str) -> list[Any]:
        return [p for t, p in self.sent if t == type_]


class Clock:
    def __init__(self, ms: float) -> None:
        self.ms = ms

    def __call__(self) -> float:
        return self.ms


@pytest.fixture
def hub() -> RecordingHub:
    return RecordingHub()


@pytest.fixture
def clock() -> Clock:
    return Clock(datetime(2026, 10, 27, 10, 0).astimezone().timestamp() * 1000)


@pytest.fixture
def nudges(db: Database, bus: EventBus, hub: RecordingHub, clock: Clock) -> NudgeService:
    return NudgeService(hub, bus, NudgeLogRepo(db), ConfigRepo(db), clock)  # type: ignore[arg-type]


@pytest.fixture
def dnd(db: Database, hub: RecordingHub, nudges: NudgeService) -> DndService:
    return DndService(hub, ConfigRepo(db), DndLogRepo(db), nudges)  # type: ignore[arg-type]


@pytest.fixture
def briefing(db: Database, nudges: NudgeService) -> BriefingService:
    return BriefingService(BriefingRepo(db), ConfigRepo(db), nudges, sleep=lambda _s: None)


@pytest.fixture
def presence(db: Database, bus: EventBus, hub: RecordingHub, nudges: NudgeService, dnd: DndService, briefing: BriefingService) -> Iterator[PresenceService]:
    yield PresenceService(hub, bus, ConfigRepo(db), nudges, dnd, briefing)  # type: ignore[arg-type]


def say(id_: str, priority: int, kind: str = "test", **extra: Any) -> dict[str, Any]:
    return {"text": id_, "nudge": {"id": id_, "kind": kind, "priority": priority, **extra}}


class TestGatekeeperDoor:
    def test_reactive_lines_go_straight_to_the_windows(self, nudges: NudgeService, hub: RecordingHub) -> None:
        assert nudges.request({"text": "hello"}) == "shown"
        assert hub.of("say") == [{"text": "hello"}]
        assert hub.of("nudge.show") == []

    def test_unprompted_lines_are_decided_shown_and_logged(self, nudges: NudgeService, hub: RecordingHub, db: Database, events: list[BuddyEvent]) -> None:
        assert nudges.request(say("a", 2)) == "shown"
        assert hub.of("nudge.show")[0]["nudge"] == {"id": "a", "kind": "test", "priority": 2}
        assert [r["outcome"] for r in db.select("SELECT outcome FROM nudge_log")] == ["shown"]
        assert any(e.type == "nudge.outcome" and e.payload["outcome"] == "shown" for e in events)

    def test_typing_reported_by_the_overlay_delays_helpful_lines(self, nudges: NudgeService) -> None:
        assert nudges.request(say("a", 2), {"typing": True}) == "queued"
        assert nudges.pending() == 1

    def test_caps_survive_a_restart(self, db: Database, bus: EventBus, hub: RecordingHub, clock: Clock) -> None:
        first = NudgeService(hub, bus, NudgeLogRepo(db), ConfigRepo(db), clock)  # type: ignore[arg-type]
        for i in range(8):
            clock.ms += 10 * 60_000
            first.request(say(f"st-{i}", 3, "smalltalk"))
        again = NudgeService(hub, bus, NudgeLogRepo(db), ConfigRepo(db), clock)  # type: ignore[arg-type]
        again.restore(0)
        clock.ms += 10 * 60_000
        assert again.request(say("st-9", 3, "smalltalk")) == "dropped"


class TestDnd:
    def test_on_clears_chatter_announces_and_off_says_hello(self, dnd: DndService, nudges: NudgeService, hub: RecordingHub, clock: Clock) -> None:
        nudges.request(say("later", 2), {"typing": True})
        assert nudges.pending() == 1
        change = dnd.start("soft", None, "command", clock.ms)
        assert change["announce"] == "enter" and change["line"]
        assert nudges.pending() == 0  # waiting chatter is dropped
        assert dnd.mode() == "soft"
        # a P0 reminder during soft DND becomes a silent notification
        nudges.request(say("rem", 0))
        assert hub.of("notify")[-1]["silent"] is True
        off = dnd.end("manual", clock.ms)
        assert off is not None and off["announce"] == "exit"
        assert dnd.mode() is None

    def test_timed_dnd_ends_by_itself(self, dnd: DndService, clock: Clock) -> None:
        dnd.start("soft", clock.ms + 5 * 60_000, "tray", clock.ms)
        assert dnd.load(clock.ms + 4 * 60_000) is not None
        assert dnd.load(clock.ms + 6 * 60_000) is None

    def test_typed_commands(self, dnd: DndService) -> None:
        on = dnd.run_command("shh for 1 hour")
        assert on is not None and on[1] is True and "shh" in on[0].lower()
        clarify = dnd.run_command("shh for a while")  # "for how long?"
        assert clarify is not None and clarify[1] is False and "how long" in clarify[0]
        off = dnd.run_command("wake up")
        assert off is not None and off[1] is True
        assert dnd.run_command("wake up") == ("I'm already awake!", False)
        assert dnd.run_command("buy milk") is None


class TestBriefing:
    def test_counts_as_briefed_only_once_really_shown(self, briefing: BriefingService, nudges: NudgeService, db: Database) -> None:
        day = logical_day_key(datetime.now().astimezone())
        # typing holds the P1 briefing back: queued is not "shown"
        nudges.report_attention({"typing": True})
        briefing.trigger()
        assert not BriefingRepo(db).shown(day) or nudges.pending() == 0
        nudges.report_attention({"typing": False})
        nudges.flush()
        briefing.trigger()
        assert BriefingRepo(db).shown(day)

    def test_replay_is_reactive(self, briefing: BriefingService, hub: RecordingHub) -> None:
        briefing.replay()
        assert hub.of("say") and "nudge" not in hub.of("say")[-1]


class TestPresenceAndQuick:
    def test_task_cheer_is_ambient_small_talk(self, presence: PresenceService, bus: EventBus, hub: RecordingHub) -> None:
        presence._started -= 60  # past the launch-quiet window
        bus.publish(BuddyEvent("task.completed", {"task": {}}))
        shown = hub.of("nudge.show")
        assert shown and shown[-1]["nudge"]["kind"] == "smalltalk" and shown[-1]["nudge"]["priority"] == 3

    def test_quick_commands_reach_their_services(
        self, db: Database, bus: EventBus, hub: RecordingHub, nudges: NudgeService, dnd: DndService, briefing: BriefingService
    ) -> None:
        calls: list[tuple[str, object]] = []

        class Audio:
            def set_manual(self, request: str) -> None:
                calls.append(("music", request))

        class Mood:
            def ask_now(self) -> None:
                calls.append(("mood-ask", None))

            def answer(self, score: int, source: str) -> None:
                calls.append(("mood", (score, source)))

            def maybe_ask(self) -> None:
                calls.append(("mood-maybe", None))

        class Weather:
            def say_now(self) -> None:
                calls.append(("weather", None))

        p = PresenceService(hub, bus, ConfigRepo(db), nudges, dnd, briefing, audio=Audio(), weather=Weather(), mood=Mood())  # type: ignore[arg-type]
        assert p.run_slash("/music on") == ("Music mode on. I'll bop along! 🎵", False)
        assert p.run_slash("/mood 4") == ("Got it, thank you.", True)
        assert p.run_slash("/mood") == ("Let me ask you properly.", True)
        assert p.command("weather") == ("Checking the sky…", True)
        assert p.command("briefing") == ("Here's your day!", True)
        # words are the chat's to understand (its tools call `command`); only slash commands run here
        assert p.run_slash("music on") is None and p.run_slash("call mom") is None
        assert calls == [("music", "on"), ("mood", (4, "command")), ("mood-ask", None), ("weather", None)]
        p.on_return("idle")
        assert calls[-1] == ("mood-maybe", None)

    def test_quiet_commands_go_through_the_dnd_parser(self, presence: PresenceService) -> None:
        on = presence.command("shh", "for 1 hour")
        assert on[1] is True and "shh" in on[0].lower()
        assert presence.command("shh", "for a while")[1] is False  # "for how long?"
        assert presence.command("wake")[1] is True
        assert presence.command("wake") == ("I'm already awake!", False)
        strict = presence.command("shh", "strict until 11pm")
        assert strict[1] is True

    def test_slash_forms(self) -> None:
        assert parse_slash("/shh for 1 hour") == ("shh", "for 1 hour")
        assert parse_slash("/shh") == ("shh", "")
        assert parse_slash("/Wake") == ("wake", "")
        assert parse_slash("/music off") == ("music", "off")
        assert parse_slash("/mood 3") == ("mood", "3")
        assert parse_slash("/task buy milk") is None and parse_slash("shh") is None and parse_slash("/shhh") is None
