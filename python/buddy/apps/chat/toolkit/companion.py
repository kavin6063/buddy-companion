"""Chat tools for the buddy itself: quiet mode, the briefing, music mode, mood, weather, names, the evening
journal and grammar correction. The commands are the same ones the slash commands run (PresenceService)."""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from pydantic import Field, field_validator

from buddy.apps.chat.grammar import GrammarService
from buddy.apps.chat.toolkit.base import Args, NoArgs, Tool, ToolResult, TurnContext
from buddy.apps.companion.presence import PresenceService, Verb
from buddy.infrastructure.db.repositories.config import ConfigRepo


class QuietMode(Args):
    on: bool = Field(True, description="True to go quiet, false to wake the buddy up again")
    duration: str = Field("", max_length=40, description="How long, as the user said it: '1 hour', '30 min'")
    until: str = Field("", max_length=40, description="Until when, as the user said it: '3pm', 'tomorrow'")
    strict: bool = Field(False, description="True if they want no reminders at all, not even urgent ones")


class MusicMode(Args):
    on: bool = Field(description="True when music starts, false when it stops")


class LogMood(Args):
    score: int | None = Field(None, ge=1, le=5, description="1 awful … 5 great, if the user gave a number; empty to ask them")


class Name(Args):
    name: str = Field(min_length=1, max_length=40, description="The name, as the user wrote it")

    @field_validator("name")
    @classmethod
    def _a_name(cls, v: str) -> str:
        if not re.fullmatch(r"[^\W\d_][\w .'-]*", v):
            raise ValueError("a name is letters (and spaces, dots, hyphens, apostrophes)")
        return v[0].upper() + v[1:]


class Journal(Args):
    entry: str = Field(min_length=1, max_length=500, description="What the user said about their day, in their words")


class CorrectGrammar(Args):
    sentence: str = Field(min_length=1, max_length=4000, description="The text to correct, copied exactly from the user's message")


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


class CompanionTools:
    def __init__(self, presence: PresenceService, config: ConfigRepo, grammar: GrammarService, journal: Callable[[str], None]) -> None:
        self._presence = presence
        self._config = config
        self._grammar = grammar
        self._journal = journal

    def tools(self) -> list[Tool[Any]]:
        return [
            Tool("quiet_mode", "Make the buddy quiet (do not disturb), optionally for a while or until a time, or wake it up again.", QuietMode, self.quiet),
            Tool("play_briefing", "Show today's briefing (what's on today).", NoArgs, lambda a, ctx: self._run("briefing")),
            Tool("music_mode", "Turn music mode on or off (the buddy bops along).", MusicMode, lambda a, ctx: self._run("music", "on" if a.on else "off")),
            Tool("log_mood", "Log how the user feels today on a 1-5 scale, or ask them.", LogMood, lambda a, ctx: self._run("mood", str(a.score or ""))),
            Tool("weather_now", "Check the weather now.", NoArgs, lambda a, ctx: self._run("weather")),
            Tool("set_user_name", "The user tells you their name or what to call them.", Name, self.set_user_name),
            Tool("set_buddy_name", "The user gives you, the buddy, a new name.", Name, self.set_buddy_name),
            Tool(
                "save_journal",
                "Save the user's answer to your question about their day.",
                Journal,
                self.save_journal,
                available=lambda ctx: ctx.checkin_pending,
            ),
            Tool("correct_grammar", "Correct the grammar of a sentence the user asks you to fix ('correct this: …').", CorrectGrammar, self.correct),
        ]

    def _run(self, verb: Verb, arg: str = "") -> ToolResult:
        reply, announced = self._presence.command(verb, arg)
        # the buddy says an announced line itself (a speech bubble); the chat just acknowledges it
        return ToolResult(True, reply, f"✓ {verb}", reply, final=True, facts=[] if announced else [reply])

    def quiet(self, a: QuietMode, ctx: TurnContext) -> ToolResult:
        if not a.on:
            return self._run("wake")
        span = f"for {a.duration}" if a.duration else f"until {a.until}" if a.until else ""
        return self._run("shh", f"{'strict ' if a.strict else ''}{span}".strip())

    def set_user_name(self, a: Name, ctx: TurnContext) -> ToolResult:
        self._config.set("user_name", a.name)
        return ToolResult(True, f"the user's name is now {a.name}", f"👋 {a.name}", f"Nice to meet you, {a.name}! 😊", facts=[a.name])

    def set_buddy_name(self, a: Name, ctx: TurnContext) -> ToolResult:
        self._config.set("buddy_name", a.name)
        return ToolResult(True, f"your name is now {a.name}", f"✨ {a.name}", f"{a.name}! I love it 😄 That's me from now on.", facts=[a.name])

    def save_journal(self, a: Journal, ctx: TurnContext) -> ToolResult:
        self._journal(a.entry)
        return ToolResult(True, "saved to the journal; reply kindly to what they said", "📓 Journal", "Thanks for telling me 💛")

    def correct(self, a: CorrectGrammar, ctx: TurnContext) -> ToolResult:
        if _norm(a.sentence) not in _norm(ctx.user_text):
            return ToolResult(False, "the sentence must be copied exactly from the user's message; call correct_grammar again with it", "⚠️ correct_grammar")
        fixed = self._grammar.correct(a.sentence)
        if fixed is None:
            return ToolResult(True, "couldn't correct it", "", "I couldn't correct that one. Try a shorter piece, or rephrasing it?", final=True)
        return ToolResult(True, fixed, "✍️ Corrected", fixed, final=True, correction={"original": a.sentence, "corrected": fixed})
