"""The WebSocket hub: how the backend reaches the windows. Each window keeps one
socket; `post` is safe to call from sync code on any thread (the scheduler,
services after commit) and fans the envelope out to every connected window."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from fastapi import WebSocket

from buddy.clock import now_local, to_iso
from buddy.log import log


class Hub:
    def __init__(self) -> None:
        self._clients: dict[WebSocket, str] = {}
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, ws: WebSocket, window: str) -> None:
        await ws.accept()
        self._clients[ws] = window

    def disconnect(self, ws: WebSocket) -> None:
        self._clients.pop(ws, None)

    @property
    def windows(self) -> list[str]:
        return list(self._clients.values())

    def post(self, type_: str, payload: Any) -> None:
        """Broadcast from any thread; drops silently when no window is connected."""
        if self._loop is None:
            return
        envelope = json.dumps({"v": 1, "type": type_, "at": to_iso(now_local()), "payload": payload}, ensure_ascii=False, default=str)
        self._loop.call_soon_threadsafe(lambda: self._loop and self._loop.create_task(self._broadcast(envelope)))

    async def _broadcast(self, envelope: str) -> None:
        for ws in list(self._clients):
            try:
                await ws.send_text(envelope)
            except Exception:
                self.disconnect(ws)
                log("server", level="warn", where="ws", msg="dropped a dead socket")
