"""User settings: the keys and their defaults. `defaults.json` is the one source: the sidecar reads
it here and the webview takes its key types from it (the `@appconfig` alias), so a setting is added in one place."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Final

DEFAULTS: Final[dict[str, str]] = json.loads((Path(__file__).parent / "defaults.json").read_text(encoding="utf-8"))


def is_config_key(key: str) -> bool:
    return key in DEFAULTS
