"""One chat turn, start to finish. Slash commands (/shh, /briefing…) run at once, with no model; grammar mode
(the chat's "G" toggle) corrects the message instead of answering it; everything else is one agent turn
(agent.py): the model, the tools it can use this turn, and what's true right now (context.py)."""

from __future__ import annotations

import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from buddy import log
from buddy.apps.actions.service import ActionsService
from buddy.apps.chat.agent import Agent, AgentTurn
from buddy.apps.chat.context import EXAMPLE_TURNS, Background, context_block, context_message, system_prompt, time_of_day
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.grammar import GrammarService
from buddy.apps.chat.memory import SHORT_TERM_TURNS, MemoryService
from buddy.apps.chat.toolkit.base import TurnContext
from buddy.apps.chat.toolkit.tasks import open_tasks
from buddy.clock import Clock, parse_iso
from buddy.domain.chat.personality import personality
from buddy.domain.lines.pick import line_text
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo

#: A message after this long a quiet is the start of a new session (the model greets the user).
SESSION_GAP = timedelta(minutes=30)
#: The evening check-in's answer is expected within this long.
CHECKIN_TTL = timedelta(minutes=30)


@dataclass
class ChatReply:
    text: str
    tools: list[dict[str, Any]] = field(default_factory=list)
    draft: dict[str, Any] | None = None
    choices: list[dict[str, str]] = field(default_factory=list)
    changed: bool = False
    correction: dict[str, str] | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "text": self.text,
            "tools": self.tools,
            "draft": self.draft,
            "choices": self.choices,
            "changed": self.changed,
            "correction": self.correction,
        }


class Conversation:
    """The little the chat remembers between turns besides the history: when the last message came, and whether
    the buddy is waiting for an answer to its evening check-in. Per process, guarded for the server's threads."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._last: datetime | None = None
        self._checkin_at: datetime | None = None

    def note_turn(self, now: datetime) -> bool:
        """Records a message; True when it starts a session."""
        with self._lock:
            start = self._last is None or now - self._last >= SESSION_GAP
            self._last = now
            return start

    def ask_checkin(self, now: datetime) -> None:
        with self._lock:
            self._checkin_at = now

    def take_checkin(self, now: datetime) -> bool:
        """True (once) when this message may answer the check-in."""
        with self._lock:
            pending = self._checkin_at is not None and now - self._checkin_at < CHECKIN_TTL
            self._checkin_at = None
            return pending


def journal_line(now: datetime, entry: str) -> str:
    return f"{now.astimezone():%a %-d %b} ({time_of_day(now)}): {entry.strip()}"


class ChatService:
    def __init__(
        self,
        actions: ActionsService,
        habits: HabitsRepo,
        automation: AutomationRepo,
        dialog: DialogService,
        agent: Agent,
        grammar: GrammarService,
        memory: MemoryService,
        chat_log: ChatLogRepo,
        config: ConfigRepo,
        clock: Clock,
        slash: Callable[[str], tuple[str, bool] | None] = lambda _text: None,
    ) -> None:
        self._actions = actions
        self._habits = habits
        self._automation = automation
        self._dialog = dialog
        self._agent = agent
        self._grammar = grammar
        self._memory = memory
        self._log = chat_log
        self._config = config
        self._clock = clock
        self._slash = slash
        self.conversation = Conversation()

    # ---------- what the model is told ----------

    def _turn_context(self, said: str, now: datetime) -> TurnContext:
        return TurnContext(
            now=now,
            user_text=said,
            open_tasks=open_tasks(self._actions, now),
            habits=tuple(h.name for h in self._habits.list_rows()),
            draft=self._dialog.current(),
            checkin_pending=self.conversation.take_checkin(now),
        )

    def _background(self, said: str, now: datetime, session_start: bool) -> Background:
        stats = self._actions.stats()
        focus = self._automation.active_focus()
        habit_lines = tuple(
            f"{s.habit.name} (streak {s.streak}{', done' if s.done_this_period >= s.habit.target else ''} this {'week' if s.habit.frequency == 'weekly' else 'day'})"
            for s in self._habits.all_stats(now)
        )
        return Background(
            user_name=self._config.get("user_name"),
            open_count=stats["open"],
            overdue=stats["overdue"],
            done_today=stats["doneToday"],
            habit_lines=habit_lines,
            focus_until=f"{parse_iso(focus.ends_at).astimezone():%H:%M}" if focus is not None else None,
            facts=tuple(self._memory.recall(said)),
            summaries=tuple(self._memory.recent_summaries()),
            journal=tuple(j.content for j in self._log.list_memories("journal", 2)),
            session_start=session_start,
        )

    # ---------- persistence ----------

    def _persist(self, model: str, said: str, out: ChatReply, *, extract: bool, turn: AgentTurn | None = None) -> ChatReply:
        self._log.add_message("user", said)
        self._log.add_message("assistant", out.text)
        metrics = (
            {"steps": turn.steps, "prompt_tokens": turn.prompt_tokens, "output_tokens": turn.output_tokens, "model_ms": turn.model_ms, "fell_back": turn.fell_back}
            if turn is not None
            else {}
        )
        log.log("chat", model=model, user=said, reply=out.text, tools=[{"name": t["name"], **t["result"]} for t in out.tools], **metrics)
        self._memory.note_turn(said, learn=extract)
        return out

    # ---------- the turn ----------

    def send_message(self, said: str, mode: str = "chat") -> ChatReply:
        model = self._config.get("chat_model")
        now = self._clock.now()
        session_start = self.conversation.note_turn(now)
        if mode == "grammar":
            corrected = self._grammar.correct(said.strip())
            if corrected is None:
                return self._persist(model, said, ChatReply(text="I couldn't correct that one. Try a shorter piece, or rephrasing it?"), extract=False)
            return self._persist(model, said, ChatReply(text=corrected, correction={"original": said.strip(), "corrected": corrected}), extract=False)
        instant = self._slash(said)
        if instant is not None:
            return self._persist(model, said, ChatReply(text=instant[0]), extract=False)

        ctx = self._turn_context(said, now)
        cfg = self._config
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt(cfg.get("buddy_name") or "Buddy", personality(cfg.get("personality")), cfg.get("user_name"))},
            *EXAMPLE_TURNS,
            *({"role": m.role, "content": m.content} for m in self._log.recent_messages(SHORT_TERM_TURNS)),
            context_message(context_block(ctx, self._background(said, now, session_start))),
            {"role": "user", "content": said},
        ]
        turn = self._agent.run(model, messages, ctx)
        out = ChatReply(text=turn.text, tools=[{"name": name, "result": r.as_dict()} for name, r in turn.results])
        for _, r in turn.results:
            if r.draft is not None:
                out.draft, out.choices = r.draft, r.choices
            if r.correction is not None:
                out.correction = r.correction
        out.changed = (out.draft or {}).get("status") == "approved" or any(r.ok and r.draft is None and r.correction is None for _, r in turn.results)
        return self._persist(model, said, out, extract=not turn.results, turn=turn)

    def persist_external(self, said: str, reply: str) -> None:
        """A turn answered in the webview (its own slash commands) still lands in the history."""
        self._persist(self._config.get("chat_model"), said, ChatReply(text=reply), extract=False)

    def evening_checkin(self) -> str:
        """The scheduler's evening check-in line; the next chat message may answer it (save_journal)."""
        self.conversation.ask_checkin(self._clock.now())
        return line_text("checkin.evening", {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}, "How was your day? 😊")


__all__ = ["ChatReply", "ChatService", "Conversation", "journal_line"]
