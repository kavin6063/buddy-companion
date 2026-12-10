"""JSONL logs under ~/.buddy/logs, the same shape the app has always written:
one object per line, `at` first ({"at": iso, ...}). Never raises: logging must
not take the feature down with it."""

from __future__ import annotations

import json
import sys
import threading
from pathlib import Path
from typing import Any

from buddy.clock import now_local, to_iso

_lock = threading.Lock()
_dir: Path | None = None


def init(logs_dir: Path) -> None:
    global _dir
    logs_dir.mkdir(parents=True, exist_ok=True)
    _dir = logs_dir


def log(name: str, **fields: Any) -> None:
    """Appends one line to <logs>/<name>.jsonl."""
    line = json.dumps({"at": to_iso(now_local()), **fields}, ensure_ascii=False, default=str)
    if _dir is None:
        print(f"[{name}] {line}", file=sys.stderr)
        return
    safe = "".join(c for c in name if c.isalnum() or c in "-_") or "server"
    try:
        with _lock, (_dir / f"{safe}.jsonl").open("a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError as e:  # a full disk must not crash the scheduler
        print(f"log failed: {e}", file=sys.stderr)
