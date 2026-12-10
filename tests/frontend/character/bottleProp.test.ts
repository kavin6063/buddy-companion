import { describe, expect, it } from "vitest";
import { bottleGrid, bottleSprite, DROP_LIFE, POSES, PROP_BOX, propAngle, renderProp, stepDrops, toFrame, type Drop } from "@frontend/components/character/bottleProp";

const arm = { fill: [200, 30, 40] as const, outline: [20, 20, 20] as const, band: [30, 60, 200] as const };
const opaque = (buf: Uint8ClampedArray) => {
  let n = 0;
  for (let i = 3; i < buf.length; i += 4) if (buf[i]) n++;
  return n;
};

describe("water prop", () => {
  it("is a tall bottle, taller than the buddy (~56px), with a cap, clear top and blue water", () => {
    const g = bottleGrid();
    expect(g.length).toBeGreaterThan(60);
    expect(g.every((r) => r.length === g[0].length)).toBe(true);
    const all = g.join("");
    for (const key of ["k", "d", "a", "M", "b", "h", "B", "w"]) expect(all).toContain(key);
    expect(g[0].length / g.length).toBeLessThan(0.4);
  });

  it("waves ±12° around its lean and rotates around the hand", () => {
    const { lean } = POSES.show_bottle;
    const angles = Array.from({ length: 200 }, (_, i) => (propAngle("show_bottle", i / 100) * 180) / Math.PI);
    expect(Math.max(...angles)).toBeCloseTo(lean + 12, 0);
    expect(Math.min(...angles)).toBeCloseTo(lean - 12, 0);
    expect(propAngle("show_bottle", 1.23, true)).toBeCloseTo((lean * Math.PI) / 180);
    // the grip stays in the hand whatever the angle
    const [x, y] = toFrame(9, 54, POSES.show_bottle.hand, 0.7);
    expect([x, y]).toEqual(POSES.show_bottle.hand);
  });

  it("rotating keeps the bottle solid (no holes) and inside the prop box", () => {
    const counts = [0, 0.3, 0.9, -1.8].map((angle) => {
      const buf = new Uint8ClampedArray(PROP_BOX.w * PROP_BOX.h * 4);
      renderProp(buf, { anim: "show_bottle", shoulder: [40, 34], angle, drops: [], arm, held: bottleSprite() });
      return opaque(buf);
    });
    const min = Math.min(...counts),
      max = Math.max(...counts);
    expect(min).toBeGreaterThan(1000);
    expect((max - min) / max).toBeLessThan(0.12);
  });

  it("flicks a few droplets when a wave turns, which then fall, fade and disappear", () => {
    let rnd = 0.3;
    const rng = () => (rnd = (rnd * 9301 + 49297) % 233280 / 233280);
    let drops: Drop[] = [];
    let spin = 0;
    let prev = propAngle("show_bottle", 0);
    let spawned = 0;
    for (let i = 1; i <= 120; i++) {
      const t = i / 60;
      const angle = propAngle("show_bottle", t);
      const before = drops.length;
      const r = stepDrops(drops, 1 / 60, { anim: "show_bottle", t, prevAngle: prev, angle, prevSpin: spin, rng });
      spawned += Math.max(0, r.drops.length - before);
      drops = r.drops;
      spin = r.spin;
      prev = angle;
    }
    expect(spawned).toBeGreaterThanOrEqual(6); // ~2 turns per second × 3 drops
    expect(drops.length).toBeLessThanOrEqual(24);
    expect(drops.every((d) => d.age < DROP_LIFE)).toBe(true);
    const falling = stepDrops([{ x: 0, y: 0, vx: 0, vy: 0, age: 0 }], 0.2, { anim: "walk_bottle", t: 0, prevAngle: 0, angle: 0, prevSpin: 0, rng: () => 0.99 });
    expect(falling.drops[0].y).toBeGreaterThan(0);
  });

  it("draws the arm from the shoulder to the hand", () => {
    const buf = new Uint8ClampedArray(PROP_BOX.w * PROP_BOX.h * 4);
    renderProp(buf, { anim: "walk_bottle", shoulder: [40, 35], angle: 0, drops: [], arm, held: bottleSprite() });
    const at = (x: number, y: number) => buf[((y - PROP_BOX.y0) * PROP_BOX.w + (x - PROP_BOX.x0)) * 4 + 3];
    expect(at(40, 35)).toBe(255);
    const [hx, hy] = POSES.walk_bottle.hand;
    expect(at(Math.round((40 + hx) / 2), Math.round((35 + hy) / 2))).toBe(255);
  });
});
