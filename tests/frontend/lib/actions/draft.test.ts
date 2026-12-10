import { describe, expect, it } from "vitest";
import type { ActionView } from "@shared/types/action";
import { describeDraft, draftToInput, emptyDraft, PRESETS, viewToDraft, withType } from "@lib/actions/draft";
import { parseRule, ruleText, scheduleAt } from "@lib/actions/input";
import { groupActions } from "@lib/actions/group";
import { repeatLabel, scheduleLabel } from "@lib/actions/describe";

const NOW = new Date(2026, 9, 24, 14); // Sat 24 Oct 2026 14:00

describe("the action form", () => {
  it("a task needs only a title; a reminder or alarm needs a time", () => {
    expect(draftToInput({ ...emptyDraft("task"), title: "Pay rent" }, NOW)).toMatchObject({ ok: true, input: { type: "task", schedule: null } });
    expect(draftToInput({ ...emptyDraft("alarm"), title: "Wake", whenPreset: "none" }, NOW)).toMatchObject({ ok: false, field: "when" });
    expect(draftToInput({ ...emptyDraft("task"), title: " " }, NOW)).toMatchObject({ ok: false, field: "title" });
  });

  it("weekly repeats use the chosen days; tasks keep their lead time, reminders fire on time", () => {
    const r = draftToInput({ ...emptyDraft("task"), title: "Gym", whenPreset: "tomorrow9", repeat: "weekly", days: ["MO", "TH"], lead: 60 }, NOW);
    expect(r.ok && r.input.schedule).toMatchObject({ kind: "repeat", freq: "weekly", byday: ["MO", "TH"], local_time: "09:00", lead_min: 60 });
    const rem = draftToInput({ ...emptyDraft("reminder"), title: "Call", whenPreset: "tomorrow9", lead: 60 }, NOW);
    expect(rem.ok && rem.input.schedule?.lead_min).toBe(0);
  });

  it("'every N minutes' reminders carry their active hours", () => {
    const r = draftToInput({ ...emptyDraft("reminder"), title: "Water", mode: "every", every: 30 }, NOW);
    expect(r.ok && r.input.schedule).toMatchObject({ kind: "interval", every_min: 30, active_start: "08:00", active_end: "22:00" });
  });

  it("holding the bottle never changes what an action is", () => {
    const r = draftToInput({ ...emptyDraft("task"), title: "Buy water", emoji: "obj:bottle", visit: true }, NOW);
    expect(r.ok && r.input).toMatchObject({ type: "task", emoji: "obj:bottle", schedule: null });
  });

  it("alarms always visit; switching type keeps the title", () => {
    const r = draftToInput({ ...emptyDraft("alarm"), title: "Wake", whenPreset: "tomorrow9", visit: false }, NOW);
    expect(r.ok && r.input.alert_style).toBe("swing");
    expect(withType({ ...emptyDraft("task"), title: "Stretch" }, "reminder")).toMatchObject({ type: "reminder", title: "Stretch", whenPreset: "in1h" });
  });

  it("an existing action round-trips through the form", () => {
    const due = new Date(2026, 9, 26, 9);
    const v: ActionView = {
      id: 1, type: "task", title: "Standup", notes: "", tags: "work", priority: 3, emoji: null, alert_style: "walk", status: "active", created_at: "", completed_at: null, updated_at: null,
      schedule: scheduleAt(due, parseRule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"), 10), next: null,
    };
    const d = viewToDraft(v);
    expect(d).toMatchObject({ repeat: "weekdays", lead: 10, visit: true, entrance: "walk", priority: 3 });
    const back = draftToInput(d, NOW);
    expect(back.ok && back.input.schedule).toEqual(v.schedule);
  });

  it("summarises what Buddy will do", () => {
    expect(describeDraft({ ...emptyDraft("reminder"), title: "Water", mode: "every", every: 60, emoji: "💧" }, NOW)).toBe("Buddy swings down with 💧 every 1 h · only 08:00–22:00");
    expect(describeDraft({ ...emptyDraft("task"), title: "x" }, NOW)).toMatch(/no time/);
    expect(describeDraft({ ...emptyDraft("alarm"), title: "x", whenPreset: "tomorrow9", repeat: "daily" }, NOW)).toBe("⏰ Rings tomorrow 09:00 until you stop it · every day");
  });

  it("every preset is a valid action", () => {
    for (const p of PRESETS) expect(draftToInput({ ...emptyDraft(p.draft.type), ...p.draft }, NOW).ok).toBe(true);
  });
});

describe("repeat rules", () => {
  it("read RRULE bodies and write them back", () => {
    expect(parseRule("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR")).toEqual({ freq: "weekly", every: 2, byday: ["MO", "FR"] });
    expect(parseRule("FREQ=HOURLY")).toBeNull();
    expect(ruleText({ freq: "weekly", every: 2, byday: ["MO"] })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO");
  });
  it("describe themselves in plain words", () => {
    const mon = new Date(2026, 9, 26, 9);
    expect(repeatLabel(scheduleAt(mon, parseRule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"), 0))).toBe("weekdays");
    expect(repeatLabel(scheduleAt(new Date(2026, 0, 31, 9), parseRule("FREQ=MONTHLY"), 0))).toBe("monthly on the 31st");
    expect(scheduleLabel(scheduleAt(mon, parseRule("FREQ=WEEKLY;BYDAY=MO,WE"), 0))).toBe("every Mon, Wed at 09:00");
  });
});

describe("list sections", () => {
  const v = (id: number, p: Partial<ActionView>): ActionView => ({
    id, type: "task", title: String(id), notes: "", tags: "", priority: 2, emoji: null, alert_style: null, status: "active", created_at: "", completed_at: null, updated_at: null, schedule: null, next: null, ...p,
  });
  const occ = (iso: string) => ({ id: 1, action_id: 1, scheduled_for: iso, fire_at: iso, state: "pending" as const, rings: 0, fired_at: null, resolved_at: null });
  it("puts each action in one section, in a fixed order", () => {
    const now = new Date(2026, 9, 24, 12);
    const groups = groupActions(
      [
        v(1, {}),
        v(2, { next: occ(new Date(2026, 9, 24, 9).toISOString()) }),
        v(3, { next: occ(new Date(2026, 9, 24, 18).toISOString()) }),
        v(4, { type: "reminder", schedule: { kind: "interval", every_min: 30, active_start: null, active_end: null, lead_min: 0, snooze_min: null, missed_policy: null } }),
        v(5, { status: "paused" }),
        v(6, { type: "reminder", next: occ(new Date(2026, 9, 24, 9).toISOString()) }),
      ],
      now,
    );
    expect(groups.map((g) => [g.key, g.items.map((x) => x.id)])).toEqual([
      ["overdue", [2]],
      ["today", [3, 6]],
      ["every", [4]],
      ["none", [1]],
      ["paused", [5]],
    ]);
  });
});
