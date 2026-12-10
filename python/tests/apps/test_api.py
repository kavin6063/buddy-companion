"""The HTTP surface: auth, the error contract, one full round trip, and the WS broadcast."""

from __future__ import annotations

import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from buddy.config import Settings
from buddy.main import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    home = Path(tempfile.mkdtemp())
    app = create_app(Settings(home=home), token="secret")
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


def test_rejects_a_missing_or_wrong_token(client: TestClient) -> None:
    assert client.get("/actions", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/health").status_code == 200  # health stays open for supervision


def test_error_contract_shapes(client: TestClient) -> None:
    missing = client.get("/actions/9999")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"
    invalid = client.post("/actions", json={"type": "nope", "title": ""})
    assert invalid.status_code == 422


def test_full_round_trip_with_ws_broadcast(client: TestClient) -> None:
    with client.websocket_connect("/ws?token=secret&window=dashboard") as ws:
        created = client.post(
            "/actions",
            json={"type": "reminder", "title": "Call mom", "schedule": {"kind": "once", "at": "2099-01-01T09:00:00.000Z", "lead_min": 0}},
        ).json()
        assert created["next"]["state"] == "pending"

        def until(*wanted: str) -> list[dict]:
            """Collects messages until every wanted type arrived (the live scheduler may interleave time.daily)."""
            seen: list[dict] = []
            missing = set(wanted)
            while missing:
                m = ws.receive_json()
                assert m["v"] == 1
                seen.append(m)
                missing.discard(m["type"])
            return seen

        # create announces itself on the automation bus (task.created) and tells the windows to refresh
        msgs = until("buddy-event", "data-changed")
        assert any(m["type"] == "buddy-event" and m["payload"]["type"] == "task.created" for m in msgs)

        resolved = client.post(f"/occurrences/{created['next']['id']}/resolve", json={"type": "done"}).json()
        assert resolved["status"] == "done"
        # the bus publishes task.completed before the router's data-changed, so it is already in this batch
        msgs = until("data-changed")
        assert any(m["type"] == "buddy-event" and m["payload"]["type"] == "task.completed" for m in msgs if isinstance(m["payload"], dict))

    assert client.get("/actions/stats").json() == {"open": 0, "doneToday": 1, "overdue": 0}
    assert client.post("/system/tick").json() == {"ran": True}


def test_snooze_pause_and_reopen(client: TestClient) -> None:
    v = client.post(
        "/actions",
        json={"type": "reminder", "title": "Stretch", "schedule": {"kind": "interval", "every_min": 30}},
    ).json()
    paused = client.post(f"/actions/{v['id']}/paused", json={"paused": True}).json()
    assert paused["status"] == "paused" and paused["next"] is None
    resumed = client.post(f"/actions/{v['id']}/paused", json={"paused": False}).json()
    assert resumed["status"] == "active" and resumed["next"] is not None

    todo = client.post("/actions", json={"type": "task", "title": "Dateless", "schedule": None}).json()
    snoozed = client.post(f"/actions/{todo['id']}/snooze", json={"until": "2099-01-01T09:00:00.000Z"}).json()
    assert snoozed["next"]["fire_at"] == "2099-01-01T09:00:00.000Z"
    done = client.post(f"/actions/{todo['id']}/complete").json()
    assert done["status"] == "done"
    back = client.post(f"/actions/{todo['id']}/reopen").json()
    assert back["status"] == "active"


def test_the_handshake_file_is_written_while_running_and_removed_on_shutdown() -> None:
    import json

    home = Path(tempfile.mkdtemp())
    settings = Settings(home=home)
    with TestClient(create_app(settings, port=4321, token="t0k", handshake=True)):
        info = json.loads(settings.handshake_path.read_text(encoding="utf-8"))
        assert (info["port"], info["token"]) == (4321, "t0k")
    assert not settings.handshake_path.exists()


def test_a_newer_instances_handshake_survives_our_shutdown() -> None:
    import json

    settings = Settings(home=Path(tempfile.mkdtemp()))
    with TestClient(create_app(settings, port=1, token="old", handshake=True)):
        settings.handshake_path.write_text(json.dumps({"port": 2, "token": "new", "pid": 1}), encoding="utf-8")
    assert json.loads(settings.handshake_path.read_text(encoding="utf-8"))["token"] == "new"


def test_every_service_with_a_background_loop_is_started() -> None:
    from dataclasses import fields

    from buddy import container

    c = container.init(Settings(home=Path(tempfile.mkdtemp())), db=None)
    runnable = [getattr(c, f.name) for f in fields(c) if hasattr(getattr(c, f.name), "run_forever")]
    assert {id(x) for x in runnable} == {id(x) for x in c.loops()}


class TestBrowserAccess:
    """The webview is a browser on another origin: it sends a token-less preflight before every call that carries the token."""

    ORIGIN = "http://localhost:1420"

    def test_the_preflight_is_answered_without_a_token(self, client: TestClient) -> None:
        r = client.options(
            "/chat/send",
            headers={"Authorization": "", "Origin": self.ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"},
        )
        assert r.status_code == 200 and r.headers["access-control-allow-origin"] == self.ORIGIN
        assert "authorization" in r.headers["access-control-allow-headers"].lower()

    @pytest.mark.parametrize(("method", "path"), [("PUT", "/config/buddy_name"), ("PATCH", "/habits/1"), ("DELETE", "/actions/1"), ("POST", "/focus/start")])
    def test_every_method_the_ui_uses_passes_the_preflight(self, client: TestClient, method: str, path: str) -> None:
        # the fixture's client sends the token on everything; a browser never does on a preflight
        headers = {"Authorization": "", "Origin": self.ORIGIN, "Access-Control-Request-Method": method, "Access-Control-Request-Headers": "authorization,content-type"}
        r = client.options(path, headers=headers)
        assert r.status_code == 200 and method in r.headers["access-control-allow-methods"]

    def test_a_refused_request_still_carries_cors_headers_so_the_page_can_read_the_error(self, client: TestClient) -> None:
        r = client.get("/config", headers={"Authorization": "Bearer nope", "Origin": self.ORIGIN})
        assert r.status_code == 401 and r.headers["access-control-allow-origin"] == self.ORIGIN
        assert r.json()["error"]["code"] == "unauthorized"

    def test_other_origins_get_no_cors_headers(self, client: TestClient) -> None:
        r = client.get("/health", headers={"Origin": "http://evil.example"})
        assert "access-control-allow-origin" not in r.headers
