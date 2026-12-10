import { describe, expect, it } from "vitest";
import { floorLift, GROUND } from "@frontend/components/character/ground";

describe("floorLift (a safe zone above the bottom that clears the Dock)", () => {
  // the user's MacBook, measured with NSScreen: frame 1710×1112, 38 pt menu bar; the overlay window is the work area
  const mac = { screenW: 1710, screenH: 1112, originX: 0, originY: 38, innerW: 1710 };
  const at = (bottomGap: number) => floorLift({ ...mac, innerH: 1112 - 38 - bottomGap });

  it("an auto-hidden Dock reserves nothing below the work area (bottom gap 0): stands clear of where it slides up", () => {
    expect(at(0)).toBe(GROUND.dockClearance);
  });

  it("older macOS keeping a ~4 pt strip for the hidden Dock: also stands clear", () => {
    expect(at(4)).toBe(GROUND.dockClearance);
  });

  it("a Dock always shown at the bottom: the window already ends above it, so just a small gap", () => {
    expect(at(60)).toBe(GROUND.gap);
  });

  it("a Dock shown on a side: nothing to clear at the bottom, so just a small gap", () => {
    expect(floorLift({ ...mac, originX: 70, innerW: 1710 - 70, innerH: 1112 - 38 })).toBe(GROUND.gap);
  });

  it("clearance is enough for a standard Dock and the gap stays small", () => {
    expect(GROUND.dockClearance).toBeGreaterThanOrEqual(48);
    expect(GROUND.gap).toBeLessThanOrEqual(12);
  });
});
