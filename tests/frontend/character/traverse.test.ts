import { describe, expect, it } from "vitest";
import { bodyRotation, fromHand, pickTarget, releasedEnd, ropeBody, shotEnd, startTraverse, stepTraverse, TRAVERSE, type Traverse, type TraverseEnv } from "@frontend/components/character/traverse";

/** Deterministic rng: a repeating sequence of fractions. */
const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};
const env = (over: Partial<TraverseEnv> = {}): TraverseEnv => ({ w: 1440, h: 900, W: 128, H: 128, scale: 2, rng: seq([0.5]), ...over });

const run = (t: Traverse, e: TraverseEnv, seconds: number, each?: (t: Traverse) => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    stepTraverse(t, 1 / 60, e);
    each?.(t);
    if (t.landing) break;
  }
  return t;
};

describe("picking the next web anchor", () => {
  it("lands ahead in the travel direction, high on the screen and inside the margins", () => {
    const e = env();
    const { to, dir } = pickTarget({ x: 900, y: 400 }, -1, e);
    expect(dir).toBe(-1);
    expect(to.x).toBeLessThan(900);
    expect(to.x).toBeGreaterThanOrEqual(e.W / 2);
    expect(to.y).toBeGreaterThan(0);
    expect(to.y).toBeLessThan(400);
    expect(to.y).toBeLessThanOrEqual(TRAVERSE.height[1] * e.h);
  });

  it("flips the direction near a screen edge instead of leaving the screen", () => {
    const e = env();
    const { to, dir } = pickTarget({ x: 120, y: 400 }, -1, e);
    expect(dir).toBe(1);
    expect(to.x).toBeGreaterThan(120);
    expect(to.x).toBeLessThanOrEqual(e.w - e.W / 2);
  });

  it("keeps the whole swing on screen: its bottom above the floor, its far side inside the edges", () => {
    const e = env({ h: 500, rng: seq([1]) }); // the highest anchor and the longest reach
    const body = { x: 800, y: 300 };
    const { to, dir } = pickTarget(body, -1, e);
    const len = Math.hypot(to.x - body.x, to.y - body.y);
    const far = to.x + dir * len * Math.sin(TRAVERSE.release[1]);
    expect(to.y + len).toBeLessThanOrEqual(e.h - e.H);
    expect(far).toBeGreaterThanOrEqual(e.W / 2);
    expect(far).toBeLessThanOrEqual(e.w - e.W / 2);
    expect(Math.abs(to.x - body.x)).toBeGreaterThan(100); // still a real swing, not a dangle
  });
});

describe("a swinging burst", () => {
  it("shoots first, then swings on the new web with the old one let go", () => {
    const e = env();
    const t = startTraverse({ x: 900, y: 0 }, { x: 900, y: 200 }, { x: 0, y: 0 }, e);
    expect(t.phase).toBe("shoot");
    expect(t.shot).not.toBeNull();
    run(t, e, 0.25);
    expect(t.phase).toBe("swing");
    expect(t.shot).toBeNull();
    expect(t.released?.to).toEqual({ x: 900, y: 0 });
    expect(t.anchor.x).toBeLessThan(900);
  });

  it("travels in its direction and lets go high on the far side, flying forward and upward", () => {
    const e = env();
    const t = startTraverse({ x: 1000, y: 0 }, { x: 1000, y: 200 }, { x: 0, y: 0 }, e);
    run(t, e, 0.25);
    const x0 = t.body.x;
    let flew = false;
    run(t, e, 4, (s) => {
      if (s.phase === "fly" && !flew) {
        flew = true;
        expect(s.vel.x).toBeLessThan(0); // leftward momentum
        expect(s.vel.y).toBeLessThan(0); // still rising
        expect(s.body.x).toBeLessThan(x0);
        expect(s.shot).not.toBeNull();
      }
    });
    expect(flew).toBe(true);
  });

  it("always has the energy to reach its release angle, so a burst never fizzles", () => {
    const e = env({ rng: seq([0.5, 0.1, 0.9]) });
    const t = startTraverse({ x: 700, y: 0 }, { x: 700, y: 400 }, { x: 0, y: 0 }, e);
    t.swingsLeft = 20;
    let swings = 0;
    let lastPhase = t.phase;
    run(t, e, 40, (s) => {
      if (s.phase === "fly" && lastPhase === "swing") swings++;
      lastPhase = s.phase;
    });
    expect(swings).toBeGreaterThanOrEqual(15);
  });

  it("bounces between the screen edges, flipping to face the other way", () => {
    const e = env({ rng: seq([0.9, 0.2, 0.5]) });
    const t = startTraverse({ x: 500, y: 0 }, { x: 500, y: 200 }, { x: 0, y: 0 }, e);
    t.swingsLeft = 40;
    const dirs = new Set<number>();
    run(t, e, 30, (s) => {
      dirs.add(s.dir);
      expect(s.body.x).toBeGreaterThan(-e.W);
      expect(s.body.x).toBeLessThan(e.w + e.W);
      expect(s.body.y).toBeLessThan(e.h + e.H);
    });
    expect(dirs).toEqual(new Set([-1, 1]));
  });

  it("ends at the high point of the last swing, nearly still, with a web back to the top edge", () => {
    const e = env({ rng: seq([0]) }); // the fewest swings
    const t = startTraverse({ x: 900, y: 0 }, { x: 900, y: 200 }, { x: 0, y: 0 }, e);
    const swings = t.swingsLeft;
    expect(swings).toBe(TRAVERSE.swings[0]);
    run(t, e, 30);
    expect(t.landing).not.toBeNull();
    expect(t.swingsLeft).toBe(0);
    expect(Math.abs(t.theta)).toBeGreaterThan(0.5);
    expect(Math.abs(t.omega)).toBeLessThan(0.3);
    expect(t.landing?.ax).toBeCloseTo(t.body.x, 5);
    expect(t.landing?.len).toBeCloseTo(t.body.y, 5);
    // stepping further changes nothing
    const snapshot = JSON.stringify(t);
    stepTraverse(t, 1 / 60, e);
    expect(JSON.stringify(t)).toBe(snapshot);
  });

  it("is deterministic for the same random sequence", () => {
    const a = run(startTraverse({ x: 900, y: 0 }, { x: 900, y: 200 }, { x: 0, y: 0 }, env({ rng: seq([0.3, 0.7]) })), env({ rng: seq([0.3, 0.7]) }), 5);
    const b = run(startTraverse({ x: 900, y: 0 }, { x: 900, y: 200 }, { x: 0, y: 0 }, env({ rng: seq([0.3, 0.7]) })), env({ rng: seq([0.3, 0.7]) }), 5);
    expect(a).toEqual(b);
  });
});

describe("drawing helpers", () => {
  it("places the body on the rope and leans into the flight", () => {
    expect(ropeBody({ x: 100, y: 50 }, 100, 0)).toEqual({ x: 100, y: 150 });
    const flying: Traverse = { ...startTraverse({ x: 900, y: 0 }, { x: 900, y: 200 }, { x: 0, y: 0 }, env()), phase: "fly", vel: { x: -400, y: 0 } };
    expect(bodyRotation(flying)).toBeGreaterThan(0);
    expect(Math.abs(bodyRotation({ ...flying, vel: { x: -5000, y: 0 } }))).toBeLessThanOrEqual(0.35);
  });

  it("mirrors the free hand when the sprite is flipped and rotates it with the body", () => {
    const body = { x: 100, y: 100 };
    expect(fromHand(body, 0, { x: -50, y: 8 }, 1, false)).toEqual({ x: 50, y: 108 });
    expect(fromHand(body, 0, { x: -50, y: 8 }, 1, true)).toEqual({ x: 150, y: 108 });
    const turned = fromHand(body, Math.PI / 2, { x: -50, y: 0 }, 1, false);
    expect(turned.x).toBeCloseTo(100);
    expect(turned.y).toBeCloseTo(50);
  });

  it("grows a shot web from the hand to the target and slackens a released one", () => {
    const hand = { x: 0, y: 0 };
    const shot = { to: { x: 100, y: 0 }, t: 0, dur: 1 };
    expect(shotEnd(shot, hand)).toEqual(hand);
    expect(shotEnd({ ...shot, t: 1 }, hand)).toEqual(shot.to);
    const rel = releasedEnd({ to: { x: 100, y: 0 }, t: 0.5, dur: 1 }, hand);
    expect(rel.opacity).toBeCloseTo(0.5);
    expect(rel.at.x).toBeGreaterThan(0);
    expect(rel.at.x).toBeLessThan(100);
  });
});
