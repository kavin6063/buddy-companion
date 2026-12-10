import { describe, expect, it } from "vitest";
import type { Occurrence, Schedule } from "@shared/types/action";
import { ALARM, transition, type OccContext } from "@lib/actions/lifecycle";
import { scheduleAt, scheduleEvery, parseRule } from "@lib/actions/input";

const NOW = new Date(2026, 9, 24, 10);
const once: Schedule = scheduleAt(NOW, null, 0);
const daily: Schedule = scheduleAt(NOW, parseRule("FREQ=DAILY"), 0);
const hourly: Schedule = scheduleEvery(60, null);
const occ = (state: Occurrence["state"], rings = 0) => ({ state, rings });
const ctx = (type: OccContext["type"], schedule: Schedule | null): OccContext => ({ type, schedule });

describe("alarms", () => {
  it("ring up to the limit, then wait for an answer; ignoring the last one counts as missed", () => {
    let o = occ("pending");
    for (let ring = 1; ring < ALARM.maxRings; ring++) {
      const t = transition(ctx("alarm", once), o, { type: "fire" }, NOW);
      expect(t).toMatchObject({ state: "ringing", rings: ring });
      o = occ("ringing", ring);
    }
    const last = transition(ctx("alarm", once), o, { type: "fire" }, NOW);
    expect(last).toMatchObject({ state: "firing", rings: ALARM.maxRings, fireAt: null });
    expect(transition(ctx("alarm", once), occ("firing", 5), { type: "expire" }, NOW)).toMatchObject({ state: "missed", action: "done" });
    // a repeating alarm keeps going: the scheduler makes the next one
    expect(transition(ctx("alarm", daily), occ("firing", 5), { type: "expire" }, NOW)?.action).toBeUndefined();
  });

  it("an ignored alarm scene changes nothing (it rings again by itself); snooze resets the rings", () => {
    expect(transition(ctx("alarm", once), occ("ringing", 2), { type: "timeout" }, NOW)).toBeNull();
    expect(transition(ctx("alarm", once), occ("ringing", 2), { type: "snooze" }, NOW)).toMatchObject({ state: "snoozed", rings: 0, fireAt: new Date(NOW.getTime() + 5 * 60_000).toISOString() });
  });
});

describe("tasks", () => {
  it("dismissing a task's alert keeps it to do; ticking it off finishes it", () => {
    expect(transition(ctx("task", once), occ("firing"), { type: "dismiss" }, NOW)).toMatchObject({ state: "dismissed" });
    expect(transition(ctx("task", once), occ("dismissed"), { type: "done" }, NOW)).toMatchObject({ state: "done", action: "done", resolved: true });
  });

  it("completing today's repeating task leaves the series running", () => {
    expect(transition(ctx("task", daily), occ("pending"), { type: "done" }, NOW)).toMatchObject({ state: "done" });
    expect(transition(ctx("task", daily), occ("pending"), { type: "done" }, NOW)?.action).toBeUndefined();
  });

  it("a snoozed task can still be completed, and done is final", () => {
    expect(transition(ctx("task", once), occ("snoozed"), { type: "done" }, NOW)?.state).toBe("done");
    expect(transition(ctx("task", once), occ("done"), { type: "snooze" }, NOW)).toBeNull();
  });
});

describe("reminders and intervals", () => {
  it("an ignored reminder asks again later; a dismissed one-off is over", () => {
    expect(transition(ctx("reminder", once), occ("firing"), { type: "timeout" }, NOW)).toMatchObject({ state: "snoozed" });
    expect(transition(ctx("reminder", once), occ("firing"), { type: "dismiss" }, NOW)).toMatchObject({ state: "dismissed", action: "done" });
  });

  it("an interval nobody answered is skipped so the next one gets scheduled", () => {
    expect(transition(ctx("reminder", hourly), occ("firing"), { type: "expire" }, NOW)).toMatchObject({ state: "skipped", resolved: true });
    expect(transition(ctx("reminder", hourly), occ("firing"), { type: "pause" }, NOW)).toMatchObject({ state: "skipped", action: "paused" });
  });

  it("snooze uses the schedule's own delay when it has one", () => {
    const s = { ...hourly, snooze_min: 3 };
    expect(transition(ctx("reminder", s), occ("firing"), { type: "snooze" }, NOW)?.fireAt).toBe(new Date(NOW.getTime() + 3 * 60_000).toISOString());
  });
});
