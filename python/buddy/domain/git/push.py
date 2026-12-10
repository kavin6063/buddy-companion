"""Git push cheer: the `git.pushed` payload the global pre-push hook writes, the prompt for
a cheerful line, the presets for when the model is slow or down, and the reply clean-up.
Port of src/backend/git/push.ts."""

from __future__ import annotations

import random
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Final

MAX_CHEER_CHARS: Final = 120


@dataclass(frozen=True, slots=True)
class GitPush:
    repo: str
    branch: str
    remote: str = "origin"
    commits: int = 1


def parse_git_push(payload: Any) -> GitPush | None:
    """The payload comes from a file any process can write, so it is checked field by field."""
    if not isinstance(payload, dict):
        return None
    repo, branch = payload.get("repo"), payload.get("branch")
    remote = payload.get("remote", "origin")
    commits = payload.get("commits", 1)
    if not isinstance(repo, str) or not repo or not isinstance(branch, str) or not branch or not isinstance(remote, str):
        return None
    if isinstance(commits, float) and commits.is_integer():
        commits = int(commits)
    if not isinstance(commits, int) or isinstance(commits, bool) or commits < 0:
        return None
    return GitPush(repo=repo, branch=branch, remote=remote, commits=commits)


def _plural(n: int) -> str:
    return "1 commit" if n == 1 else f"{n} commits"


def cheer_prompt(p: GitPush) -> str:
    return " ".join(
        [
            f'The user just pushed {_plural(p.commits)} to branch "{p.branch}" of the repo "{p.repo}".',
            "Write ONE short, cheerful, happy message (max 12 words) celebrating it, with one emoji.",
            "Reply with only the message.",
        ]
    )


_FALLBACKS: Final[tuple[Callable[[GitPush], str], ...]] = (
    lambda p: f"Pushed to {p.branch}! Ship it! 🚀",
    lambda p: f"Yay, {p.repo} is up to date! 🎉",
    lambda p: f"{_plural(p.commits)} shipped. Nice work! ✨",
    lambda p: f"Push complete on {p.branch}. You're on fire! 🔥",
)


def fallback_cheer(p: GitPush, pick: Callable[[], float] = random.random) -> str:
    """Used when Ollama is slow, down, or returns junk. `pick` is injectable for tests."""
    return _FALLBACKS[int(pick() * len(_FALLBACKS)) % len(_FALLBACKS)](p)


_QUOTES: Final = re.compile(r"^[\"'“”‘’`]+|[\"'“”‘’`]+$")  # noqa: RUF001 - the curly quotes are the point


def sanitize_cheer(text: str) -> str | None:
    """Squeezes a model reply into one short line, or None when nothing usable is left."""
    line = next((s.strip() for s in text.split("\n") if s.strip()), None)
    if line is None:
        return None
    unquoted = _QUOTES.sub("", line).strip()
    if not unquoted:
        return None
    return f"{unquoted[: MAX_CHEER_CHARS - 1].rstrip()}…" if len(unquoted) > MAX_CHEER_CHARS else unquoted


def drain_new_lines(data: bytes, offset: int) -> tuple[list[str], int]:
    """Complete new lines after `offset` and the offset to resume from (port of lib.rs drain_new_lines).
    A file that shrank is read from the start; a trailing partial line waits for the next read."""
    start = 0 if len(data) < offset else offset
    tail = data[start:]
    end = tail.rfind(b"\n")
    if end < 0:
        return [], start
    lines = [s.strip() for s in tail[:end].decode("utf-8", errors="replace").splitlines() if s.strip()]
    return lines, start + end + 1
