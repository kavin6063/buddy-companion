"""Music detection (port of src/backend/audio/music.ts, PRD Tier 2 §3.6-3.7).

Spotify / Music player state polled through AppleScript, plus a manual mode for browser music that switches itself
off after 3 hours. Pure; the service does the polling. A "denied" read is what the AppleScript call reports for
osascript error -1743 (Automation permission refused): the app is remembered and never asked again.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from typing import Final, Literal, TypeGuard, get_args

MusicApp = Literal["Spotify", "Music"]
MUSIC_APPS: Final[tuple[MusicApp, ...]] = ("Spotify", "Music")

# What the player query returns: the player state, "off" when the app isn't running, or a failure
# ("denied" = osascript -1743, "error" = anything else).
PlayerRead = Literal["playing", "paused", "stopped", "off", "denied", "error"]
MusicSource = MusicApp | Literal["manual"]
_READS: Final = get_args(PlayerRead)


def is_music_app(v: object) -> TypeGuard[MusicApp]:
    """Narrows a stored name (config `music_denied` is a JSON list of strings) to a MusicApp."""
    return v in MUSIC_APPS


def is_player_read(v: object) -> TypeGuard[PlayerRead]:
    """Narrows what the player query returned to a PlayerRead."""
    return v in _READS


class MUSIC:
    # Poll while an app runs / recheck for the process.
    app_poll_ms: Final = 5_000
    process_poll_ms: Final = 15_000
    # Manual mode ("music on") gives up after this, so a forgotten toggle doesn't keep the notes up all day.
    manual_max_ms: Final = 3 * 3_600_000
    # Non-playing reads in a row before the notes stop (a track change never flickers them).
    stop_after: Final = 2


@dataclass(frozen=True, slots=True)
class MusicState:
    playing: bool = False
    # Which app is playing, or manual.
    source: MusicSource | None = None
    misses: int = 0
    manual_until: float | None = None
    denied: tuple[MusicApp, ...] = ()
    # Apps seen running on the last read (polled faster).
    running: tuple[MusicApp, ...] = ()

    def with_denied(self, denied: tuple[MusicApp, ...]) -> MusicState:
        """A copy with the denied list loaded from config (the TS passed it to freshMusic at start-up)."""
        return replace(self, denied=denied)


def fresh_music(denied: tuple[MusicApp, ...] = ()) -> MusicState:
    return MusicState(denied=denied)


def music_step(s: MusicState, reads: Mapping[MusicApp, PlayerRead], now_ms: float) -> MusicState:
    """One poll of every app: the first `playing` wins; two misses in a row end detected music. Denied apps are remembered."""
    denied = s.denied
    running: list[MusicApp] = []
    playing_app: MusicApp | None = None
    for app in MUSIC_APPS:
        r = reads.get(app)
        if r is None:
            continue
        if r == "denied" and app not in denied:
            denied = (*denied, app)
        if r not in ("off", "error", "denied"):
            running.append(app)
        if r == "playing" and playing_app is None:
            playing_app = app
    seen = replace(s, denied=denied, running=tuple(running))
    if s.source == "manual":
        expired = s.manual_until is not None and now_ms >= s.manual_until
        return replace(seen, playing=False, source=None, manual_until=None, misses=0) if expired else seen
    if playing_app is not None:
        return replace(seen, playing=True, source=playing_app, misses=0)
    if not s.playing:
        return seen
    misses = s.misses + 1
    return replace(seen, playing=False, source=None, misses=0) if misses >= MUSIC.stop_after else replace(seen, misses=misses)


def set_manual(s: MusicState, on: bool, now_ms: float) -> MusicState:
    """ "music on" / "music off" / tray toggle."""
    if on:
        return replace(s, playing=True, source="manual", misses=0, manual_until=now_ms + MUSIC.manual_max_ms)
    return replace(s, playing=False, source=None, misses=0, manual_until=None)


def askable(s: MusicState, enabled: bool) -> list[MusicApp]:
    """Apps worth asking: detection enabled, not denied."""
    return [a for a in MUSIC_APPS if a not in s.denied] if enabled else []


def music_poll_ms(s: MusicState) -> int:
    """Ms until the next poll: 5 s while an app runs, 15 s otherwise."""
    return MUSIC.app_poll_ms if s.running else MUSIC.process_poll_ms


# ---- the rare lines (PRD §3.3): visuals always, speech rationed ----

SpeechKind = Literal["headphones", "music"]


@dataclass(frozen=True, slots=True)
class SpeechRule:
    every_ms: int
    chance: float


SPEECH: Final[dict[SpeechKind, SpeechRule]] = {
    "headphones": SpeechRule(every_ms=3_600_000, chance=0.5),
    "music": SpeechRule(every_ms=2 * 3_600_000, chance=0.4),
}


@dataclass(frozen=True, slots=True)
class SpeechMemory:
    headphones_at: float = -math.inf
    music_at: float = -math.inf


@dataclass(frozen=True, slots=True)
class SpeakDecision:
    ok: bool
    mem: SpeechMemory


def fresh_speech() -> SpeechMemory:
    return SpeechMemory()


def may_speak(kind: SpeechKind, mem: SpeechMemory, now_ms: float, rng: Callable[[], float]) -> SpeakDecision:
    """Should this event get a line? At most one per window, and only with the configured chance."""
    rule = SPEECH[kind]
    last = mem.headphones_at if kind == "headphones" else mem.music_at
    if now_ms - last < rule.every_ms:
        return SpeakDecision(ok=False, mem=mem)
    # the window starts at the attempt, so a 50 % "no" still waits an hour (never a burst of retries)
    nxt = replace(mem, headphones_at=now_ms) if kind == "headphones" else replace(mem, music_at=now_ms)
    return SpeakDecision(ok=rng() < rule.chance, mem=nxt)


# Ask again at most this often.
OFFER_EVERY_MS: Final = 7 * 86_400_000


def should_offer_detection(*, enabled: bool, app_running: bool, offered_at: float | None, now: float) -> bool:
    """Should buddy offer to turn music detection on? Only while it is off, a music app is open (a pgrep check, so no
    permission is involved), and no offer was made in the last week."""
    if enabled or not app_running:
        return False
    return offered_at is None or now - offered_at >= OFFER_EVERY_MS
