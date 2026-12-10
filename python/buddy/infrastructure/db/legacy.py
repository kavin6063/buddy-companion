"""One-off repairs of data written by older versions, run at startup after the migrations."""

from __future__ import annotations

from buddy.domain.actions.input_ import parse_rule
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.config import ConfigRepo

FIXUP_KEY = "actions_rrule_fixup"


def fixup_legacy_rules(db: Database, config: ConfigRepo) -> int:
    """Migration 010 turned every old repeat into a plain calendar one; this gives the ones that had an INTERVAL or BYDAY
    their rule back from `tasks_legacy`. Runs once per database (it marks itself done). Returns how many it fixed."""
    if config.get(FIXUP_KEY) == "done":
        return 0
    rows = db.select("SELECT t.id, t.recurring FROM tasks_legacy t JOIN schedules s ON s.action_id = t.id WHERE s.kind = 'repeat' AND t.recurring IS NOT NULL")
    fixed = 0
    for r in rows:
        rule = parse_rule(r["recurring"])
        if rule is None:
            continue
        db.execute("UPDATE schedules SET freq = $1, every = $2, byday = $3 WHERE action_id = $4", [rule.freq, rule.every, ",".join(rule.byday), r["id"]])
        fixed += 1
    config.set(FIXUP_KEY, "done")
    return fixed
