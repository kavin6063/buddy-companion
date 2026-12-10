"""Long-term memory: facts the user tells the buddy, recall by embedding, and old chat turns folded into
summaries. Facts arrive two ways: the chat's `remember` tool ("remember that …"), and a background pass that
runs once the chat has been quiet for a while, reading every chat message since the last pass in one call
(so it never competes with a live turn for the model)."""

from __future__ import annotations

import asyncio
import json
import re
import threading
import time
from collections.abc import Callable

from buddy import log
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ollama.client import OllamaClient, cosine

SHORT_TERM_TURNS = 12
SUMMARIZE_EVERY = 20
RECALL_TOP_K = 5

STOP = set(
    [
        "the",
        "user",
        "users",
        "is",
        "are",
        "was",
        "were",
        "a",
        "an",
        "and",
        "or",
        "of",
        "to",
        "in",
        "on",
        "at",
        "for",
        "with",
        "has",
        "have",
        "had",
        "their",
        "they",
        "them",
        "likes",
        "like",
        "their",
        "i",
        "my",
        "me",
        "you",
        "your",
        "it",
        "this",
        "that",
        "be",
    ]
)
#: The background pass runs once the chat has been quiet this long.
IDLE_SECONDS = 120
CHECK_SECONDS = 30
#: The reply's shape for fact extraction (Ollama structured outputs).
FACTS_SCHEMA = {"type": "object", "properties": {"facts": {"type": "array", "items": {"type": "string"}, "maxItems": 5}}, "required": ["facts"]}
FACTS_PROMPT = (
    "Extract durable personal facts about the user (name, job, people, routines, preferences, goals) from their messages."
    ' Ignore requests, questions and one-off plans. Reply {"facts": [...]} in the third person ("The user ..."); an empty list if there are none.'
)


def chunk[T](items: list[T], size: int) -> list[list[T]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _content_words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-z]{3,}", s.lower()) if w not in STOP]


def is_grounded(fact: str, user_text: str) -> bool:
    """A fact must be grounded in what the user actually wrote — drops facts the model made up."""
    said = _content_words(user_text)
    words = _content_words(fact)
    if not words:
        return False
    hits = [w for w in words if any(s.startswith(w[:5]) or w.startswith(s[:5]) for s in said)]
    return len(hits) / len(words) >= 0.5


class MemoryService:
    def __init__(self, log: ChatLogRepo, config: ConfigRepo, ollama: OllamaClient, clock: Callable[[], float] = time.monotonic) -> None:
        self._log = log
        self._config = config
        self._ollama = ollama
        self._clock = clock
        self._lock = threading.Lock()
        self._unread: list[str] = []
        self._last_turn = 0.0
        self._dirty = False

    def note_turn(self, said: str, *, learn: bool) -> None:
        """A chat turn happened; `learn`: the message may hold facts about the user (plain chat, not a command)."""
        with self._lock:
            if learn:
                self._unread.append(said)
            self._last_turn = self._clock()
            self._dirty = True

    def idle_pass(self) -> None:
        """Once the chat is quiet: facts from the messages since the last pass, then summaries. Runs at most once per quiet spell."""
        with self._lock:
            if not self._dirty or self._clock() - self._last_turn < IDLE_SECONDS:
                return
            messages, self._unread, self._dirty = self._unread, [], False
        if messages:
            self.extract_facts(messages)
        self.maybe_summarize()

    async def run_forever(self) -> None:
        while True:
            await asyncio.sleep(CHECK_SECONDS)
            try:
                await asyncio.to_thread(self.idle_pass)
            except Exception as e:  # memory is best-effort: a failed pass (Ollama down) waits for the next quiet spell
                log.log("chat", level="warn", where="memory", error=str(e))

    def _embed_one(self, text: str) -> list[float] | None:
        try:
            vectors = self._ollama.embed(self._config.get("embed_model"), [text])
            return vectors[0] if vectors else None
        except Exception:
            return None

    def remember(self, fact: str) -> None:
        v = self._embed_one(fact)
        lower = fact.lower()
        for m in self._log.list_memories("fact", 300):
            if m.content.lower() == lower:
                return
            if v is not None and m.embedding and cosine(v, m.vector()) > 0.93:
                return
        self._log.add_memory("fact", fact, v)

    def recall(self, query: str, k: int = RECALL_TOP_K) -> list[str]:
        """Top-k facts relevant to the query (cosine), falling back to most recent."""
        facts = self._log.list_memories("fact", 300)
        if not facts:
            return []
        q = self._embed_one(query)
        if q is None:
            return [f.content for f in facts[:k]]
        scored = sorted(((cosine(q, f.vector()) if f.embedding else 0.0, f) for f in facts), key=lambda x: -x[0])
        return [f.content for s, f in scored[:k] if s > 0.35 or len(facts) <= k]

    def recent_summaries(self, n: int = 2) -> list[str]:
        return [m.content for m in reversed(self._log.list_memories("summary", n))]

    def maybe_summarize(self) -> None:
        """Folds old chat turns (beyond the short-term window) into summary memories."""
        old = self._log.unsummarized_beyond(SHORT_TERM_TURNS)
        if len(old) < SUMMARIZE_EVERY:
            return
        model = self._config.get("chat_model")
        for part in chunk(old, SUMMARIZE_EVERY):
            transcript = "\n".join(f"{m.role}: {m.content}" for m in part)
            res = self._ollama.chat(
                model,
                [
                    {"role": "system", "content": "Summarize this conversation in 2-4 short bullet points. Keep names, dates, decisions and preferences."},
                    {"role": "user", "content": transcript},
                ],
                temperature=0.2,
            )
            if res.content.strip():
                self._log.add_memory("summary", res.content.strip(), self._embed_one(res.content))
            self._log.mark_summarized([m.id for m in part])

    def extract_facts(self, messages: list[str]) -> None:
        """One model call over the messages; only facts grounded in what the user wrote are kept."""
        said = "\n".join(f"- {m}" for m in messages)
        res = self._ollama.chat(
            self._config.get("chat_model"),
            [{"role": "system", "content": FACTS_PROMPT}, {"role": "user", "content": said}],
            schema=FACTS_SCHEMA,
            temperature=0.2,
        )
        try:
            parsed = json.loads(res.content)
        except ValueError:
            return
        facts = parsed.get("facts") if isinstance(parsed, dict) else None
        for f in (facts if isinstance(facts, list) else [])[:5]:
            if isinstance(f, str) and len(f) > 8 and is_grounded(f, said):
                self.remember(f)
