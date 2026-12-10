"""Headphone detection (port of src/backend/audio/classify.ts, PRD Tier 2 §3.4-3.5).

Reads the default output from `system_profiler SPAudioDataType -json`, classifies it, and confirms a change over two
reads so a momentary device switch never flickers the headphones. Pure: the service runs system_profiler.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Final, Literal, TypeGuard, get_args

Output = Literal["headphones", "speakers"]
_OUTPUTS: Final = get_args(Output)


def is_output(v: object) -> TypeGuard[Output]:
    """Narrows a stored override (a plain string from the DB or a request) to an Output."""
    return v in _OUTPUTS


@dataclass(frozen=True, slots=True)
class AudioDevice:
    name: str
    transport: str

    def as_dict(self) -> dict[str, str]:
        """The wire shape ({name, transport}), as the TS returned it."""
        return {"name": self.name, "transport": self.transport}


_ITEM_KEYS: Final = ("_name", "coreaudio_default_audio_output_device", "coreaudio_device_transport")


def _items(raw: object) -> list[dict[str, object]] | None:
    """The device dicts in the profile, or None when the shape is off (mirrors the TS Zod schema: only the fields we use
    are checked, and each one may be missing but, when present, must be a string)."""
    if not isinstance(raw, dict):
        return None
    groups = raw.get("SPAudioDataType", [])
    if not isinstance(groups, list):
        return None
    out: list[dict[str, object]] = []
    for g in groups:
        if not isinstance(g, dict):
            return None
        items = g.get("_items", [])
        if not isinstance(items, list):
            return None
        for d in items:
            if not isinstance(d, dict) or any(k in d and not isinstance(d[k], str) for k in _ITEM_KEYS):
                return None
            out.append(d)
    return out


def _str(d: Mapping[str, object], key: str) -> str:
    v = d.get(key)
    return v if isinstance(v, str) else ""


def parse_audio_profile(text: str) -> AudioDevice | None:
    """The default output device, or None when the JSON is empty, malformed or lists none (then: keep the last state)."""
    if not text.strip():
        return None
    try:
        raw: object = json.loads(text)
    except ValueError:
        return None
    devices = _items(raw)
    if devices is None:
        return None
    default = next((d for d in devices if d.get("coreaudio_default_audio_output_device") == "spaudio_yes"), None)
    return AudioDevice(name=_str(default, "_name"), transport=_str(default, "coreaudio_device_transport")) if default is not None else None


_HP_NAME: Final = re.compile(r"(airpods|beats|buds|headphone|headset|earbud|earphone|wh-\d|wf-\d|quietcomfort)", re.IGNORECASE)
_SPEAKER_NAME: Final = re.compile(r"(speaker|display|hdmi|tv\b|homepod|soundbar|airplay|monitor)", re.IGNORECASE)


def classify(dev: AudioDevice, overrides: Mapping[str, Output]) -> Output:
    """A user's correction always wins; then the name; unknown Bluetooth is guessed to be headphones."""
    o = overrides.get(dev.name)
    if o:
        return o
    if _HP_NAME.search(dev.name):
        return "headphones"
    if _SPEAKER_NAME.search(dev.name):
        return "speakers"
    if "bluetooth" in dev.transport.lower():
        return "headphones"
    return "speakers"


@dataclass(frozen=True, slots=True)
class OutputState:
    # What the buddy shows (None before the first read).
    current: Output | None = None
    # A different classification seen once; it must repeat to count.
    pending: Output | None = None
    device_name: str = ""


@dataclass(frozen=True, slots=True)
class OutputStepResult:
    state: OutputState
    # The shown output flipped (always true on the first read).
    changed: bool
    first: bool


def fresh_output() -> OutputState:
    return OutputState()


def output_step(s: OutputState, out: Output, device_name: str) -> OutputStepResult:
    """Applies one classified reading with the 2-read debounce (connect/drop/connect within a read = one equip)."""
    if s.current is None:
        return OutputStepResult(OutputState(current=out, pending=None, device_name=device_name), changed=True, first=True)
    if out == s.current:
        return OutputStepResult(replace(s, pending=None, device_name=device_name), changed=False, first=False)
    if s.pending == out:
        return OutputStepResult(OutputState(current=out, pending=None, device_name=device_name), changed=True, first=False)
    return OutputStepResult(replace(s, pending=out, device_name=device_name), changed=False, first=False)


class AUDIO_POLL:
    normal_ms: Final = 10_000
    slow_ms: Final = 30_000
    # A read slower than this doubles the interval (system_profiler can take seconds on a busy Mac).
    slow_read_ms: Final = 1500
    idle_limit_s: Final = 120


def next_audio_interval(current_ms: float, read_ms: float) -> float:
    """Doubles the interval (up to 30 s) after a slow read, back to 10 s once reads are fast again."""
    return min(AUDIO_POLL.slow_ms, current_ms * 2) if read_ms > AUDIO_POLL.slow_read_ms else AUDIO_POLL.normal_ms
