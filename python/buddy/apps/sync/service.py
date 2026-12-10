"""Exports tasks and habits as CSV or Markdown and imports them back (one bad row never stops the rest).
Port of the high-level half of src/backend/sync/importExport.ts."""

from __future__ import annotations

from buddy.apps.actions.service import ActionsService
from buddy.domain.sync.formats import (
    ACTION_COLS,
    HABIT_COLS,
    ImportItem,
    action_from_csv_row,
    action_row,
    habit_from_csv_row,
    habits_to_markdown,
    md_task_input,
    parse_csv,
    parse_markdown_tasks,
    tasks_to_markdown,
    to_csv,
)
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.log import log


class SyncService:
    def __init__(self, actions: ActionsService, habits: HabitsRepo) -> None:
        self._actions = actions
        self._habits = habits

    def export_tasks(self, kind: str) -> str:
        items = self._actions.list_views("all", limit=100_000)
        return to_csv([action_row(v) for v in items], ACTION_COLS) if kind == "csv" else tasks_to_markdown(items)

    def export_habits(self, kind: str) -> str:
        rows = [h.__dict__ for h in self._habits.list_rows(include_archived=True)]
        return to_csv(rows, HABIT_COLS) if kind == "csv" else habits_to_markdown(rows)

    def import_tasks(self, text: str, kind: str) -> int:
        items: list[ImportItem] = [md_task_input(t) for t in parse_markdown_tasks(text)] if kind == "md" else [action_from_csv_row(r) for r in parse_csv(text)]
        n = 0
        for it in items:
            if not it.input.title:
                continue
            try:
                self._actions.create(it.input, status="done" if it.done else "active", silent=True)
            except Exception as e:
                log("server", level="warn", where="import", error=repr(e), title=it.input.title)
                continue
            n += 1
        return n

    def import_habits(self, text: str) -> int:
        n = 0
        for row in parse_csv(text):
            h = habit_from_csv_row(row)
            if h is not None:
                self._habits.create(h.name, h.frequency, h.target, h.description)
                n += 1
        return n
