import { describe, expect, it } from "vitest";
import { coversScreen } from "@frontend/overlay/useActiveApp";
import { speechMs } from "@frontend/overlay/useSayListener";

describe("fullscreen detection", () => {
  it("a window as large as the display counts as fullscreen", () => {
    expect(coversScreen(1512, 982, 1512, 982)).toBe(true);
    expect(coversScreen(1512, 944, 1512, 982)).toBe(false);
  });
});

describe("bubble time", () => {
  it("scales chatter with its length between 1.8 and 6 s", () => {
    expect(speechMs("Boop!", 3, false)).toBe(1800);
    expect(speechMs("x".repeat(50), 3, false)).toBe(3000);
    expect(speechMs("x".repeat(200), 3, false)).toBe(6000);
  });
  it("keeps important lines 10 s and anything with buttons 30 s", () => {
    expect(speechMs("Good morning!", 1, false)).toBe(10_000);
    expect(speechMs("Reminder", 0, true)).toBe(30_000);
  });
});
