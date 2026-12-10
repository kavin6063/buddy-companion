"""/health, the WebSocket the windows live on, and the test/debug tick."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from buddy import container
from buddy.infrastructure.db.migrations import schema_version
from buddy.log import log

router = APIRouter()


@router.get("/health")
def health() -> dict[str, Any]:
    c = container.get()
    try:
        version = schema_version(c.db)
        return {"ok": True, "schema_version": version, "windows": c.hub.windows}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@router.post("/system/tick")
def tick() -> dict[str, bool]:
    """Runs one scheduler tick now (debug and tests); shares the loop's no-overlap guard."""
    from buddy.apps.system.state import scheduler

    s = scheduler()
    return {"ran": s.run_tick() if s else False}


@router.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    c = container.get()
    token = socket.query_params.get("token", "")
    if token != getattr(socket.app.state, "token", token):
        await socket.close(code=4401)
        return
    window = socket.query_params.get("window", "unknown")
    await c.hub.connect(socket, window)
    log("server", msg="window connected", window=window, windows=c.hub.windows)
    try:
        while True:
            # clients only send a hello; everything else they report goes over HTTP
            await socket.receive_text()
    except WebSocketDisconnect:
        c.hub.disconnect(socket)
        log("server", msg="window disconnected", window=window, windows=c.hub.windows)
