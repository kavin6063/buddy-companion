import { describe, expect, it } from "vitest";
import { SPRITE_SPEC } from "@lib/avatars/analyzeSprite";
import { findLandmarks, frameScene, RENDER, SHEET_PLAN } from "@lib/avatars/imageSheet";
import { makePose } from "@lib/avatars/imageSheet/pose";
import { figure } from "./fixtures";

describe("sheet plan", () => {
  it("has every animation in the app's row order with the right frame counts", () => {
    const rows = Object.entries(SPRITE_SPEC.animations).sort((a, b) => a[1].row - b[1].row);
    expect(SHEET_PLAN.map((r) => r.name)).toEqual(rows.map(([n]) => n));
    SHEET_PLAN.forEach((r, i) => expect(r.frames.length, r.name).toBe(rows[i][1].frames));
    expect(SHEET_PLAN.every((r) => r.frames.length <= SPRITE_SPEC.columns)).toBe(true);
  });

  it("hangs every hang row (and drink) from the web, and swings the swing rows", () => {
    for (const r of SHEET_PLAN) {
      const kinds = new Set(r.frames.map((f) => f.kind));
      if (r.name.startsWith("hang") || r.name === "drink") expect([...kinds], r.name).toEqual(["hang"]);
      else if (r.name.startsWith("swing")) expect([...kinds], r.name).toEqual(["swing"]);
      else expect([...kinds], r.name).toEqual(["stand"]);
    }
  });
});

describe("frame poses", () => {
  const lm = findLandmarks(figure());
  const k = RENDER.k;

  it("plants the feet on the ground row when standing, and lifts them on a hop", () => {
    const flat = frameScene({ kind: "stand" }, lm).pose.apply(lm.feet);
    expect(flat).toEqual([32 * k, RENDER.ground * k]);
    const hop = frameScene({ kind: "stand", bob: -6 }, lm).pose.apply(lm.feet);
    expect(hop[1]).toBe((RENDER.ground - 6) * k);
  });

  it("hangs upside down: feet near the top, head below, with a web from the top edge", () => {
    const s = frameScene({ kind: "hang" }, lm);
    const feet = s.pose.apply(lm.feet);
    const head = s.pose.apply([200, 40]);
    expect(feet[1]).toBe(RENDER.hangTop * k);
    expect(head[1]).toBeGreaterThan(feet[1]);
    expect(s.overlays[0]).toMatchObject({ kind: "line", from: [32 * k, 0] });
  });

  it("swings from a web that ends at the app's swing pivot", () => {
    const s = frameScene({ kind: "swing", extras: ["shoot"] }, lm);
    const lines = s.overlays.filter((o) => o.kind === "line");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ to: [RENDER.swingPivot[0] * k, RENDER.swingPivot[1] * k] });
  });

  it("keeps the figure within the frame", () => {
    const s = frameScene({ kind: "stand" }, lm);
    const tl = s.pose.apply([lm.box.x0, lm.box.y0]);
    const br = s.pose.apply([lm.box.x1, lm.box.y1]);
    expect(tl[0]).toBeGreaterThanOrEqual(0);
    expect(br[0]).toBeLessThanOrEqual(RENDER.frame * k);
    expect(br[1] - tl[1]).toBeLessThanOrEqual(RENDER.height * k + 1e-9);
  });
});

describe("pose matrix", () => {
  it("maps points exactly like apply(), including upside down and rotated", () => {
    const p = makePose({ anchor: [10, 20], target: [100, 200], base: 2, deg: 30, sx: 1.1, sy: 0.9, upside: true });
    const [a, b, c, d, e, f] = p.matrix;
    for (const pt of [[10, 20], [0, 0], [55, -7]] as const) {
      const [x, y] = p.apply(pt);
      expect(a * pt[0] + c * pt[1] + e).toBeCloseTo(x);
      expect(b * pt[0] + d * pt[1] + f).toBeCloseTo(y);
    }
    expect(p.apply([10, 20])).toEqual([100, 200]);
  });
});
