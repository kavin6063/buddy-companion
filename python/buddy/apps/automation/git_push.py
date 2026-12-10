"""Git push cheer: tails ~/.buddy/inbox/git-push.jsonl (one line per push, written by the
global pre-push hook), publishes `git.pushed` on the bus (recipes, the happy mood, the
overlay's push sound) and has the buddy say a model-written line. The push is the user's
own doing, so the line is reactive (never rationed); it only stays quiet during DND.
Starts at the end of the file, so pushes made while Buddy was closed aren't replayed.
Replaces lib.rs spawn_git_push_watcher, git/cheer.ts and the line half of useGitPush.ts."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Final

from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.domain.git.push import GitPush, cheer_prompt, drain_new_lines, fallback_cheer, parse_git_push, sanitize_cheer
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ollama.client import OllamaClient
from buddy.log import log

POLL_S: Final = 1.0
CHEER_TIMEOUT_S: Final = 8.0
# Several pushes in a row (a script, `git push --all`) get one cheer.
COALESCE_MS: Final = 3000


class GitPushService:
    def __init__(self, bus: EventBus, nudges: NudgeService, dnd: DndService, config: ConfigRepo, ollama: OllamaClient, inbox: Path) -> None:
        self._bus = bus
        self._nudges = nudges
        self._dnd = dnd
        self._config = config
        self._ollama = ollama
        self._inbox = inbox
        self._offset: int | None = None
        self._last_cheer = 0.0

    def _read(self) -> bytes:
        try:
            return self._inbox.read_bytes()
        except FileNotFoundError:
            return b""

    def new_lines(self) -> list[str]:
        """Complete lines added since the last read (the first read only finds the end of the file)."""
        data = self._read()
        if self._offset is None:
            self._offset = len(data)
            return []
        lines, self._offset = drain_new_lines(data, self._offset)
        return lines

    def accept(self, line: str) -> GitPush | None:
        """Publishes one inbox line; returns the push when it deserves a cheer now."""
        try:
            payload = json.loads(line)
        except ValueError as e:
            log("git-push", error=f"bad inbox line: {e}", line=line)
            return None
        if not isinstance(payload, dict):
            log("git-push", error="bad inbox line: not an object", line=line)
            return None
        self._bus.publish(BuddyEvent("git.pushed", payload))
        push = parse_git_push(payload)
        if push is None:
            log("git-push", level="warn", error="ignoring malformed git.pushed payload", line=line)
            return None
        now = now_ms()
        if self._dnd.mode() is not None or now - self._last_cheer < COALESCE_MS:
            return None
        self._last_cheer = now
        return push

    def ask_model(self, push: GitPush) -> str | None:
        reply = self._ollama.chat(self._config.get("chat_model"), [{"role": "user", "content": cheer_prompt(push)}], temperature=0.9, max_tokens=40)
        return sanitize_cheer(reply.content)

    async def cheer(self, push: GitPush) -> None:
        """A happy line about the push; a preset when the model is slow, down or says nothing usable."""
        try:
            text = await asyncio.wait_for(asyncio.to_thread(self.ask_model, push), CHEER_TIMEOUT_S)
            if text is None:
                log("proactivity", kind="git-push-cheer", fallback="empty model reply")
        except Exception as e:
            log("proactivity", kind="git-push-cheer", fallback=repr(e))
            text = None
        self._nudges.request({"text": text or fallback_cheer(push), "mood": "happy"})

    async def run_forever(self) -> None:
        while True:
            try:
                for line in await asyncio.to_thread(self.new_lines):
                    push = await asyncio.to_thread(self.accept, line)
                    if push is not None:
                        await self.cheer(push)
            except Exception as e:
                log("server", level="error", where="git-push", error=repr(e))
            await asyncio.sleep(POLL_S)
