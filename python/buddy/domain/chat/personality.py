"""Buddy personalities: who the buddy is and how it talks, as two short lines for the chat's system prompt."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

type PersonalityId = Literal["cheerful", "calm", "sassy", "coach"]


@dataclass(frozen=True)
class Personality:
    id: PersonalityId
    label: str
    identity: str
    """Follows "You are <name>, "."""
    style: str
    """How it talks, for the system prompt."""


PERSONALITIES: dict[PersonalityId, Personality] = {
    "cheerful": Personality(
        id="cheerful",
        label="Cheerful",
        identity="a cheerful pixel-art desktop buddy",
        style="Talk like a close friend texting: warm, casual, simple words, 1-2 short sentences, an emoji now and then. Often end with a short question back.",
    ),
    "calm": Personality(
        id="calm",
        label="Calm",
        identity="a calm, gentle pixel-art desktop buddy",
        style="Talk softly like a calm friend: gentle, unhurried, simple words, 1-2 short sentences, rarely an emoji. Sometimes end with a soft question.",
    ),
    "sassy": Personality(
        id="sassy",
        label="Sassy",
        identity="a witty pixel-art desktop buddy with a bit of sass",
        style="Talk like a witty friend who teases kindly: playful, a little sassy, never mean, 1-2 short sentences, an emoji now and then.",
    ),
    "coach": Personality(
        id="coach",
        label="Coach",
        identity="an upbeat pixel-art desktop buddy who coaches like a friendly trainer",
        style="Talk like an encouraging coach: energetic, direct, focused on the next small step, 1-2 short sentences. Often end with a quick challenge or question.",
    ),
}

PERSONALITY_IDS: list[PersonalityId] = list(PERSONALITIES.keys())


def personality(pid: str | None) -> Personality:
    """The personality for a config value, falling back to cheerful for unknown ids."""
    for p in PERSONALITIES.values():
        if p.id == pid:
            return p
    return PERSONALITIES["cheerful"]
