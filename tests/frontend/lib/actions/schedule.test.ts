// Runs in New York so daylight-saving changes really happen (8 Mar and 1 Nov 2026).
const TZ = process.env.TZ;
process.env.TZ = "America/New_York";

import { afterAll, describe, expect, it } from "vitest";
import type { IntervalSchedule, RepeatSchedule } from "@shared/types/action";
import { fireAtFor, intoActiveHours, localAt, nextIntervalDue, nextRepeatDue, repeatSlotAfter } from "@lib/actions/schedule";
import { parseRule, scheduleAt, scheduleEvery } from "@lib/actions/input";

afterAll(() => {
  process.env.TZ = TZ;
});

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo, d, h, mi);
function repeat(at: Date, rule: string, until: string | null = null): RepeatSchedule {
  const s = scheduleAt(at, parseRule(rule), 0, until);
  if (s.kind !== "repeat") throw new Error("expected a repeat schedule");
  return s;
}
function every(min: number, active: { start: string; end: string } | null): IntervalSchedule {
  const s = scheduleEvery(min, active);
  if (s.kind !== "interval") throw new Error("expected an interval schedule");
  return s;
}

describe("calendar repeats", () => {
  it("keeps 09:00 local across both daylight-saving changes", () => {
    const s = repeat(local(2026, 2, 6, 9), "FREQ=DAILY");
    let t = local(2026, 2, 6, 9);
    for (let i = 0; i < 5; i++) {
      t = repeatSlotAfter(s, t) ?? t;
      expect([t.getHours(), t.getMinutes()]).toEqual([9, 0]);
    }
    expect(t.getDate()).toBe(11);
    const fall = repeat(local(2026, 9, 30, 9), "FREQ=DAILY");
    const after = repeatSlotAfter(fall, local(2026, 10, 1, 8));
    expect(after && [after.getDate(), after.getHours()]).toEqual([1, 9]);
  });

  it("a time skipped by the spring-forward jump still fires that day", () => {
    const s = repeat(local(2026, 2, 7, 2, 30), "FREQ=DAILY");
    const t = repeatSlotAfter(s, local(2026, 2, 7, 23));
    expect(t?.getDate()).toBe(8);
  });

  it("weekly on chosen days, and every other week", () => {
    const mon = local(2026, 9, 26, 9); // Monday
    const s = repeat(mon, "FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(repeatSlotAfter(s, mon)?.getDate()).toBe(28);
    expect(repeatSlotAfter(s, local(2026, 9, 28, 10))?.getDate()).toBe(30);
    const fortnight = repeat(mon, "FREQ=WEEKLY;INTERVAL=2");
    expect(repeatSlotAfter(fortnight, mon)?.getTime()).toBe(local(2026, 10, 9, 9).getTime());
  });

  it("monthly on the 31st lands on the last day of shorter months", () => {
    const s = repeat(local(2026, 0, 31, 9), "FREQ=MONTHLY");
    expect(repeatSlotAfter(s, local(2026, 0, 31, 10))?.getTime()).toBe(local(2026, 1, 28, 9).getTime());
    expect(repeatSlotAfter(s, local(2026, 1, 28, 10))?.getTime()).toBe(local(2026, 2, 31, 9).getTime());
  });

  it("stops at its end date", () => {
    const s = repeat(local(2026, 9, 24, 9), "FREQ=DAILY", local(2026, 9, 25, 12).toISOString());
    expect(repeatSlotAfter(s, local(2026, 9, 24, 10))?.getDate()).toBe(25);
    expect(repeatSlotAfter(s, local(2026, 9, 25, 10))).toBeNull();
  });

  it("after a long absence, picks the latest passed slot instead of replaying each one", () => {
    const s = repeat(local(2026, 9, 1, 9), "FREQ=DAILY");
    const due = nextRepeatDue(s, local(2026, 9, 1, 9), local(2026, 9, 10, 12));
    expect(due?.getTime()).toBe(local(2026, 9, 10, 9).getTime());
    // and before the next slot arrives, the next future one
    expect(nextRepeatDue(s, local(2026, 9, 10, 9), local(2026, 9, 10, 12))?.getDate()).toBe(11);
  });
});

describe("intervals", () => {
  it("count one interval from the last answer, never landing in the past", () => {
    const s = every(45, null);
    const base = local(2026, 9, 24, 10);
    expect(nextIntervalDue(s, base, base).getTime()).toBe(local(2026, 9, 24, 10, 45).getTime());
    expect(nextIntervalDue(s, base, local(2026, 9, 24, 15)).getTime()).toBe(local(2026, 9, 24, 15).getTime());
  });

  it("wait for the active hours, including windows that wrap past midnight", () => {
    const day = { start: "08:00", end: "22:00" };
    expect(intoActiveHours(local(2026, 9, 24, 22, 30), { active_start: day.start, active_end: day.end }).getTime()).toBe(local(2026, 9, 25, 8).getTime());
    expect(intoActiveHours(local(2026, 9, 24, 12), { active_start: day.start, active_end: day.end }).getTime()).toBe(local(2026, 9, 24, 12).getTime());
    const night = { active_start: "22:00", active_end: "06:00" };
    expect(intoActiveHours(local(2026, 9, 24, 23), night).getHours()).toBe(23);
    expect(intoActiveHours(local(2026, 9, 24, 12), night).getTime()).toBe(local(2026, 9, 24, 22).getTime());
  });
});

describe("alert time", () => {
  it("subtracts the lead time; no lead means it never alerts", () => {
    const due = localAt(local(2026, 9, 25), "09:00");
    expect(fireAtFor(scheduleAt(due, null, 10), due)?.getTime()).toBe(local(2026, 9, 25, 8, 50).getTime());
    expect(fireAtFor(scheduleAt(due, null, null), due)).toBeNull();
  });
});
