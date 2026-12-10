import { describe, expect, it } from "vitest";
import { backing, liveScale } from "@frontend/components/character/pixelScale";

describe("liveScale", () => {
  it("is the size setting, a little smaller while napping", () => {
    expect(liveScale(1, false)).toBe(1);
    expect(liveScale(2, false)).toBe(2);
    expect(liveScale(1, true)).toBe(0.85);
  });
});

describe("backing", () => {
  it("sizes a canvas backing store in device pixels", () => {
    expect(backing(96, 2)).toBe(192);
    expect(backing(64 * 1.5, 2)).toBe(192);
  });
});
