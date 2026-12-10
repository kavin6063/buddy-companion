"""Grammar mode through the service with a fake model: the retry that keeps links out of the model's way,
and the cases where it must not retry or must give up. (The real model's behaviour is covered by tests/live.)"""

from __future__ import annotations

import json
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from buddy import container
from buddy.config import Settings
from buddy.infrastructure.ollama.client import ChatResult
from buddy.main import create_app
from tests.fakes.ollama import ScriptedOllama

LONG = "http://localhost:5173/investor-corner in this page of venus landing nvestor captures new api save form, we can view listing page, detail page. Thats it for now."


class FakeModel:
    """Corrects by capitalising and ending with a full stop, but collapses any sentence that holds a link to the link plus
    the last words: what small models really do with some of them."""

    def __init__(self, drop_placeholders: bool = False, always_collapse: bool = False) -> None:
        self.asked: list[str] = []
        self.drop_placeholders = drop_placeholders
        self.always_collapse = always_collapse

    def reply(self, messages: list[dict[str, Any]]) -> ChatResult:
        text = messages[-1]["content"]
        self.asked.append(text)
        if self.always_collapse or "http" in text:
            out = text.split()[0] + ". That's it for now."
        elif self.drop_placeholders:
            out = "Nothing to see."
        else:
            out = text[0].upper() + text[1:].rstrip(".") + "."
        if "LINK1" in text and self.drop_placeholders:
            out = "Fixed it."
        return ChatResult(content=json.dumps({"corrected": out}))


@pytest.fixture
def client() -> Iterator[TestClient]:
    app = create_app(Settings(home=Path(tempfile.mkdtemp())), token="secret")
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


def use(model: FakeModel) -> None:
    fake = container.get().ollama
    assert isinstance(fake, ScriptedOllama)
    fake.script(model.reply, model.reply)  # a first try and, at most, the retry with the links shielded


def send(client: TestClient, text: str) -> dict[str, Any]:
    out: dict[str, Any] = client.post("/chat/send", json={"text": text, "mode": "grammar"}).json()
    return out


def test_a_plain_sentence_is_corrected_with_one_model_call(client: TestClient) -> None:
    model = FakeModel()
    use(model)
    r = send(client, "she dont like the movies")
    assert r["correction"] == {"original": "she dont like the movies", "corrected": "She dont like the movies."}
    assert len(model.asked) == 1


def test_a_sentence_with_a_link_is_retried_with_the_link_shielded_and_the_link_kept(client: TestClient) -> None:
    model = FakeModel()
    use(model)
    r = send(client, "page http://localhost:5173/investor-corner is broken and users cant login to it since monday")
    # the first answer collapses to the link and is refused; the shielded retry succeeds
    assert len(model.asked) == 2 and "LINK1" in model.asked[1] and "http" not in model.asked[1]
    assert r["correction"]["corrected"] == "Page http://localhost:5173/investor-corner is broken and users cant login to it since monday."
    assert "LINK1" not in r["text"]


def test_it_gives_up_with_a_message_when_the_retry_fails_too(client: TestClient) -> None:
    use(FakeModel(always_collapse=True))
    r = send(client, LONG)
    assert r["correction"] is None and r["text"].startswith("I couldn't correct that one")


def test_a_model_that_loses_the_placeholder_is_not_trusted(client: TestClient) -> None:
    model = FakeModel(drop_placeholders=True)
    use(model)
    r = send(client, "page http://a.io/x is broken and users cant login to it since monday")
    assert r["correction"] is None and len(model.asked) == 2


def test_no_retry_without_a_link(client: TestClient) -> None:
    model = FakeModel(always_collapse=True)
    use(model)
    assert send(client, "she dont like the movies at all and he dont either so we left early")["correction"] is None
    assert len(model.asked) == 1
