from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from buddy import container

router = APIRouter()


class ImportIn(BaseModel):
    what: Literal["tasks", "habits"]
    kind: Literal["csv", "md"] = "csv"
    text: str


@router.get("/io/export")
def export(what: Literal["tasks", "habits"], kind: Literal["csv", "md"]) -> dict[str, str]:
    s = container.get().sync
    return {"text": s.export_tasks(kind) if what == "tasks" else s.export_habits(kind)}


@router.post("/io/import")
def import_(body: ImportIn) -> dict[str, int]:
    s = container.get().sync
    n = s.import_tasks(body.text, body.kind) if body.what == "tasks" else s.import_habits(body.text)
    container.changed()
    return {"count": n}
