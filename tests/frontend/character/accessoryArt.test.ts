import { describe, expect, it } from "vitest";
import {
  BADGE_H,
  drawBatteryBadge,
  drawHeadphones,
  drawScarf,
  drawSunglasses,
  eyeRows,
  type Put,
} from "@frontend/components/character/accessories/accessoryArt";
import { SPRITE } from "@frontend/components/character/SpriteAnimations";

function collect(draw: (put: Put) => void) {
  const pts: [number, number][] = [];
  draw((x, y) => pts.push([x, y]));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { n: pts.length, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe("accessory art follows the head box", () => {
  const upright = SPRITE.head("idle", 0);
  const hanging = SPRITE.head("hang", 0);

  it("puts the eyes at the same distance from the neck whether upright or hanging", () => {
    const u = eyeRows(upright);
    const g = eyeRows(hanging);
    expect(u.bottom - u.top).toBe(g.bottom - g.top);
    expect(upright.bottom - u.bottom).toBe(g.top - hanging.top);
  });

  it("sunglasses cover the eye rows and stay inside the head", () => {
    const eyes = eyeRows(upright);
    const b = collect((put) => drawSunglasses(put, upright));
    expect(b.minY).toBeGreaterThanOrEqual(eyes.top);
    expect(b.maxY).toBeLessThanOrEqual(eyes.bottom);
    expect(b.minX).toBeGreaterThan(upright.cx - 24);
    expect(b.maxX).toBeLessThan(upright.cx + 24);
  });

  it("the headphone band arcs over the crown: above an upright head, below a hanging one", () => {
    const u = collect((put) => drawHeadphones(put, upright));
    expect(u.minY).toBeLessThan(upright.top);
    const g = collect((put) => drawHeadphones(put, hanging));
    expect(g.maxY).toBeGreaterThan(hanging.bottom);
  });

  it("the scarf sits at the neck end and its tail mirrors with the sprite", () => {
    const s = collect((put) => drawScarf(put, upright, false));
    expect(s.minY).toBeGreaterThanOrEqual(upright.bottom - 2);
    // the tail (the rows below the wrap) is on the left unflipped and on the right flipped
    const tail = (flip: boolean) => collect((put) => drawScarf((x, y, c) => y > upright.bottom + 2 && put(x, y, c), upright, flip));
    expect(tail(false).maxX).toBeLessThan(upright.cx);
    expect(tail(true).minX).toBeGreaterThan(upright.cx);
    expect(s.n).toBe(collect((put) => drawScarf(put, upright, true)).n);
  });

  it("follows the bob: frame 2 of idle is one pixel lower", () => {
    const a = collect((put) => drawSunglasses(put, SPRITE.head("idle", 0)));
    const b = collect((put) => drawSunglasses(put, SPRITE.head("idle", 2)));
    expect(b.minY - a.minY).toBe(1);
  });

  it("the battery badge floats past the crown, inside the accessory canvas, and the low one blinks", () => {
    const u = collect((put) => drawBatteryBadge(put, upright, "battery_low", true));
    expect(u.maxY).toBeLessThan(upright.top);
    expect(u.maxY - u.minY + 1).toBe(BADGE_H);
    expect(u.minY).toBeGreaterThanOrEqual(-16);
    const g = collect((put) => drawBatteryBadge(put, hanging, "charging", true));
    expect(g.minY).toBeGreaterThan(hanging.bottom);
    expect(g.maxY).toBeLessThan(SPRITE.frameH + 16);
    const reds = (on: boolean) => {
      let n = 0;
      drawBatteryBadge((_x, _y, c) => (n += c[0] > 200 && c[1] < 80 ? 1 : 0), upright, "battery_low", on);
      return n;
    };
    expect(reds(true)).toBeGreaterThan(0);
    expect(reds(false)).toBe(0);
  });
});
