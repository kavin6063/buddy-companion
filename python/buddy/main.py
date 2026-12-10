"""The sidecar process: FastAPI app factory and the `python -m buddy.main` entry
the Tauri shell spawns. Startup order matters: migrate first, then wire the
subscribers, then start the scheduler, and only then write the handshake file
that tells the app where to find us."""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import socket
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from buddy import container, errors
from buddy.apps.actions.router import router as actions_router
from buddy.apps.actions.scheduler import Scheduler
from buddy.apps.activity.router import router as activity_router
from buddy.apps.automation.router import router as automation_router
from buddy.apps.chat.router import router as chat_router
from buddy.apps.companion.briefing import logical_day_start
from buddy.apps.companion.loop import companion_loop
from buddy.apps.companion.router import router as companion_router
from buddy.apps.habits.router import router as habits_router
from buddy.apps.proactivity.router import router as proactivity_router
from buddy.apps.sensing.router import router as sensing_router
from buddy.apps.settings.router import router as settings_router
from buddy.apps.sync.router import router as sync_router
from buddy.apps.system import state
from buddy.apps.system.router import router as system_router
from buddy.clock import Clock
from buddy.config import Settings
from buddy.errors import UpstreamUnavailable
from buddy.events import BuddyEvent
from buddy.infrastructure.db.legacy import fixup_legacy_rules
from buddy.infrastructure.db.migrations import migrate
from buddy.log import init as log_init
from buddy.log import log

ALLOWED_ORIGINS = ["http://localhost:1420", "tauri://localhost", "http://tauri.localhost"]
OPEN_PATHS = ("/health", "/ws")


class HubFx:
    """SchedulerFx over the hub and bus: say and notify go to the windows, events to both."""

    def __init__(self) -> None:
        self._c = container.get()

    def say(self, payload: dict[str, object]) -> None:
        # unprompted lines go through the gatekeeper; reactive ones (no `nudge`) straight to the windows
        self._c.nudges.request(dict(payload))

    def notify(self, title: str, body: str) -> None:
        self._c.hub.post("notify", {"title": title, "body": body})

    def publish(self, event: BuddyEvent) -> None:
        self._c.bus.publish(event)


def _write_handshake(settings: Settings, port: int, token: str) -> None:
    path = settings.handshake_path
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"port": port, "token": token, "pid": os.getpid()}), encoding="utf-8")
    tmp.chmod(0o600)
    tmp.replace(path)


def _remove_handshake(settings: Settings) -> None:
    """Removes the handshake file, but only if it is still ours (a newer instance may own it by now)."""
    try:
        info = json.loads(Path(settings.handshake_path).read_text(encoding="utf-8"))
        if int(info.get("pid", -1)) == os.getpid():
            settings.handshake_path.unlink()
    except (OSError, ValueError):
        pass


def _other_instance_alive(settings: Settings) -> bool:
    try:
        info = json.loads(settings.handshake_path.read_text(encoding="utf-8"))
        pid = int(info["pid"])
        if pid == os.getpid():
            return False
        os.kill(pid, 0)
        return True
    except (OSError, ValueError, KeyError):
        return False


async def _preload_model(c: container.Container) -> None:
    """Loads the chat model in the background at startup, so the first message isn't the one that waits for it."""
    model = c.config.get("chat_model")
    try:
        await asyncio.to_thread(c.ollama.preload, model)
        log("server", msg="model loaded", model=model)
    except UpstreamUnavailable as e:
        log("server", level="warn", msg="model preload failed", model=model, error=str(e))


def create_app(settings: Settings, *, port: int = 0, token: str = "", handshake: bool = False, clock: Clock | None = None) -> FastAPI:
    """The app. Tests may pass a frozen `clock`; the server itself always runs on the system clock."""

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        log_init(settings.logs_dir)
        c = container.init(settings, clock=clock)
        version = migrate(c.db, backup_dir=settings.home / "backups")
        fixed = fixup_legacy_rules(c.db, c.config)
        if fixed:
            log("server", msg="restored repeat rules from the old task list", count=fixed)
        c.hub.bind(asyncio.get_running_loop())
        scheduler = Scheduler(c.actions, c.bus, HubFx(), c.clock)
        state.set_scheduler(scheduler)
        c.nudges.restore(logical_day_start(datetime.now().astimezone()).timestamp() * 1000)
        c.dnd.load()  # a timed DND that ran out while the app was closed ends silently
        task = asyncio.create_task(scheduler.run_forever())
        companion = asyncio.create_task(companion_loop(c))
        sensing = [asyncio.create_task(svc.run_forever()) for svc in c.loops()]
        warm = asyncio.create_task(_preload_model(c))
        if handshake:
            _write_handshake(settings, port, token)
        log("server", msg="started", port=port, schema_version=version)
        yield
        task.cancel()
        warm.cancel()
        companion.cancel()
        for t in sensing:
            t.cancel()
        state.set_scheduler(None)
        c.db.close()
        # uvicorn re-raises SIGTERM once this has run, which ends the process before main()'s finally does
        if handshake:
            _remove_handshake(settings)

    app = FastAPI(title="buddy-server", lifespan=lifespan)
    app.state.token = token
    errors.register(app)

    @app.middleware("http")
    async def _auth(request: Request, call_next):  # type: ignore[no-untyped-def]
        if token and request.url.path not in OPEN_PATHS and request.headers.get("authorization") != f"Bearer {token}":
            return JSONResponse(status_code=401, content={"error": {"code": "unauthorized", "message": "bad or missing token"}})
        return await call_next(request)

    # Added after the auth middleware on purpose: the last one added is the outermost. CORS must see a request first, or the
    # browser's preflight (which never carries the token) is refused with a 401 and every call from the webview is blocked,
    # and even a real 401 would arrive without CORS headers, which the page can't read.
    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"])

    app.include_router(system_router)
    app.include_router(actions_router)
    app.include_router(chat_router)
    app.include_router(companion_router)
    app.include_router(sensing_router)
    app.include_router(automation_router)
    app.include_router(habits_router)
    app.include_router(proactivity_router)
    app.include_router(settings_router)
    app.include_router(sync_router)
    app.include_router(activity_router)
    return app


def main() -> None:
    settings = Settings()
    if _other_instance_alive(settings):
        print("buddy-server: another instance is already running; exiting", file=sys.stderr)
        sys.exit(0)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((settings.host, int(os.environ.get("BUDDY_PORT", "0"))))
    port = sock.getsockname()[1]
    token = secrets.token_urlsafe(32)
    app = create_app(settings, port=port, token=token, handshake=True)
    config = uvicorn.Config(app, log_level="warning", lifespan="on")
    server = uvicorn.Server(config)
    try:
        asyncio.run(server.serve(sockets=[sock]))
    finally:
        _remove_handshake(settings)


if __name__ == "__main__":
    main()
