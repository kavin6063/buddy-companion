"""Memory: the grounding rule for facts, and the background pass that learns them once the chat is quiet."""

from __future__ import annotations

from buddy.apps.chat.memory import IDLE_SECONDS, MemoryService, chunk, is_grounded
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from tests.fakes.ollama import ScriptedOllama, says


def test_grounded_facts_only() -> None:
    assert is_grounded("The user works at Acme", "i just started working at acme!") is True
    assert is_grounded("The user has three cats", "remind me to buy milk") is False


def test_chunk() -> None:
    assert chunk([1, 2, 3, 4, 5], 2) == [[1, 2], [3, 4], [5]]


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


def test_facts_are_learned_in_one_pass_once_the_chat_is_quiet(db: Database) -> None:
    model, clock, log = ScriptedOllama(), Clock(), ChatLogRepo(db)
    memory = MemoryService(log, ConfigRepo(db), model, clock)  # type: ignore[arg-type]
    memory.note_turn("i just started working at acme", learn=True)
    memory.note_turn("remind me to call mom", learn=False)  # a request: nothing to learn
    memory.note_turn("my sister priya lives in pune", learn=True)
    memory.idle_pass()
    assert model.requests == []  # still talking: nothing runs
    clock.t += IDLE_SECONDS
    model.script(says('{"facts": ["The user works at Acme", "The user has a sister named Priya in Pune", "The user owns a boat"]}'))
    memory.idle_pass()
    (req,) = model.requests
    assert req.options["schema"]["required"] == ["facts"]
    assert req.last_user == "- i just started working at acme\n- my sister priya lives in pune"
    assert sorted(m.content for m in log.list_memories("fact")) == ["The user has a sister named Priya in Pune", "The user works at Acme"]
    memory.idle_pass()  # once per quiet spell
    assert len(model.requests) == 1
