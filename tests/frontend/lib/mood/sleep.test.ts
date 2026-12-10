import { describe, expect, it } from "vitest";
import { DEFAULT_SLEEP_MIN, shouldSleep, sleepTimeoutMs, SLEEP_OPTIONS_MIN } from "@lib/mood/sleep";

const MIN = 60_000;

describe("sleepTimeoutMs", () => {
  it("defaults to 5 minutes when unset or unreadable", () => {
    expect(DEFAULT_SLEEP_MIN).toBe(5);
    expect(sleepTimeoutMs(undefined)).toBe(5 * MIN);
    expect(sleepTimeoutMs("")).toBe(5 * MIN);
    expect(sleepTimeoutMs("soon")).toBe(5 * MIN);
    expect(sleepTimeoutMs("-3")).toBe(5 * MIN);
  });
  it("turns automatic sleep off for 0", () => {
    expect(sleepTimeoutMs("0")).toBeNull();
  });
  it("reads every option offered in settings", () => {
    for (const v of SLEEP_OPTIONS_MIN) expect(sleepTimeoutMs(v)).toBe(v === "0" ? null : Number(v) * MIN);
  });
});

describe("shouldSleep", () => {
  const base = { lastInteraction: 1_000_000, timeoutMs: 5 * MIN };
  it("stays awake until the timeout has elapsed, then sleeps", () => {
    expect(shouldSleep({ ...base, now: base.lastInteraction + 5 * MIN - 1 })).toBe(false);
    expect(shouldSleep({ ...base, now: base.lastInteraction + 5 * MIN })).toBe(true);
  });
  it("wakes again as soon as the buddy is interacted with", () => {
    const now = base.lastInteraction + 20 * MIN;
    expect(shouldSleep({ ...base, now })).toBe(true);
    expect(shouldSleep({ ...base, now, lastInteraction: now })).toBe(false);
  });
  it("never sleeps when turned off", () => {
    expect(shouldSleep({ now: base.lastInteraction + 999 * MIN, lastInteraction: base.lastInteraction, timeoutMs: null })).toBe(false);
  });
});
