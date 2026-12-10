import { describe, expect, it } from "vitest";
import { findLandmarks } from "@lib/avatars/imageSheet";
import { figure, img } from "./fixtures";

describe("figure landmarks", () => {
  it("finds the box, the feet at the bottom centre and the hands at the arm tips", () => {
    const lm = findLandmarks(figure());
    expect(lm.box).toEqual({ x0: 60, y0: 40, x1: 340, y1: 460 });
    expect(lm.feet).toEqual([200, 460]);
    // hands sit just inside the outermost arm pixels, at arm height
    expect(lm.handL[0]).toBeGreaterThan(60);
    expect(lm.handL[0]).toBeLessThan(80);
    expect(lm.handR[0]).toBeGreaterThan(320);
    expect(lm.handR[0]).toBeLessThan(340);
    expect(lm.handL[1]).toBeGreaterThanOrEqual(200);
    expect(lm.handL[1]).toBeLessThanOrEqual(220);
  });

  it("puts the chest in the upper part of the figure", () => {
    const lm = findLandmarks(figure());
    expect(lm.chest[0]).toBe(200);
    expect(lm.chest[1]).toBeCloseTo(40 + 420 * 0.35);
  });

  it("refuses a fully transparent image", () => {
    expect(() => findLandmarks(img(10, 10, []))).toThrow(/no visible character/);
  });
});
