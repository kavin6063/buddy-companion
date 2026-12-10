import { describe, expect, it } from "vitest";
import { bowTarget, ropeAt, ropePath, threadUpdate, threadWidth } from "@frontend/components/character/webThread";

describe("threadUpdate (the per-loop path cache)", () => {
  it("always writes on a loop's first frame, so a restarted loop clears the previous loop's thread", () => {
    expect(threadUpdate(null, "")).toBe("");
    expect(threadUpdate(null, "M0 0C0 40 0 80 0 120")).toBe("M0 0C0 40 0 80 0 120");
  });

  it("skips unchanged paths and writes changed ones", () => {
    expect(threadUpdate("", "")).toBeNull();
    expect(threadUpdate("M0 0", "M0 0")).toBeNull();
    expect(threadUpdate("M0 0", "")).toBe("");
  });
});

describe("web thread", () => {
  it("runs from the anchor to the buddy's pivot, straight when not bowed", () => {
    expect(ropePath(120, 0)).toBe("M0 0C0 40 0 80 0 120");
    expect(ropePath(0, 5)).toBe("");
    for (const [bow, wave] of [[9, 0], [0, 6], [-4, 3]]) {
      expect(ropeAt(0, 120, bow, wave)).toBe(0);
      expect(ropeAt(120, 120, bow, wave)).toBeCloseTo(0);
    }
  });
  it("bulges by exactly the bow half-way down", () => {
    expect(ropeAt(60, 120, 6)).toBeCloseTo(6);
    expect(Math.abs(ropeAt(30, 120, 6))).toBeLessThan(6);
  });
  it("wiggles in an S of the given amplitude: one side near the top, the other near the bottom", () => {
    const xs = Array.from({ length: 121 }, (_, y) => ropeAt(y, 120, 0, 5));
    expect(Math.max(...xs)).toBeCloseTo(5, 1);
    expect(Math.min(...xs)).toBeCloseTo(-5, 1);
    expect(xs.indexOf(Math.max(...xs))).toBeLessThan(60);
    expect(ropeAt(60, 120, 0, 5)).toBeCloseTo(0);
  });
  it("only bows while moving, trailing behind the motion, and never too far", () => {
    expect(bowTarget(0, 150, 0, 2)).toBe(0);
    expect(bowTarget(0.5, 150, 0, 2)).toBeGreaterThan(0);
    expect(bowTarget(-0.5, 150, 0, 2)).toBeLessThan(0);
    expect(bowTarget(0, 150, 800, 2)).toBeLessThan(0);
    // a hard throw is capped at 15% of the length or 12px per size step
    expect(bowTarget(20, 150, 0, 2)).toBe(Math.min(150 * 0.15, 24));
    expect(bowTarget(20, 40, 0, 3)).toBeCloseTo(6);
  });
  it("keeps the original 2px thickness at every size", () => {
    expect(threadWidth()).toBe(2);
  });
});
