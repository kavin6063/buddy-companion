from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from buddy import container

router = APIRouter()


@router.get("/activity/overview")
def activity_overview(days: int = 371) -> dict[str, Any]:
    return container.get().activity.overview(max(7, min(days, 731)))
