from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from buddy import container

router = APIRouter()


@router.get("/proactivity/suggestions")
def suggestions() -> list[dict[str, Any]]:
    return container.get().proactivity.suggestions()


@router.post("/proactivity/summary")
def summary() -> dict[str, str]:
    return {"text": container.get().proactivity.summarize_day()}
