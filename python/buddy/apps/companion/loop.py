"""The companion's fast loop (every 5 s): timed DND ending on its own, and the
gatekeeper's queue re-evaluated — quickly while something waits and isn't held
back by DND, at least every minute regardless. Log retention runs once per
logical day. Ported from the overlay's useNudges/useDnd intervals and main.ts."""

from __future__ import annotations

import asyncio
import time
from datetime import datetime

from buddy.apps.companion.nudges import now_ms
from buddy.container import Container
from buddy.domain.lines.ambient import logical_day_key
from buddy.log import log

TICK_S = 5.0
FLUSH_EVERY_S = 60.0
# Nudge, DND and mood-prompt logs are kept this long.
LOG_RETENTION_MS = 90 * 86_400_000


def companion_tick(c: Container, state: dict[str, float | str]) -> None:
    c.dnd.check_expiry()
    if c.nudges.pending():
        mono = time.monotonic()
        last = float(state.get("last_flush", 0.0))
        if mono - last >= FLUSH_EVERY_S or c.dnd.mode() is None:
            state["last_flush"] = mono
            c.nudges.flush()
    day = logical_day_key(datetime.now().astimezone())
    if state.get("purged") != day:
        state["purged"] = day
        c.nudge_log.purge_before(now_ms() - LOG_RETENTION_MS)


async def companion_loop(c: Container) -> None:
    state: dict[str, float | str] = {}
    while True:
        try:
            await asyncio.to_thread(companion_tick, c, state)
        except Exception as e:
            log("server", level="error", where="companion-loop", error=repr(e))
        await asyncio.sleep(TICK_S)
