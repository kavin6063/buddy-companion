import { describe, expect, it } from "vitest";
import { flickOmega, releaseOmega, returnSettled, startReturn, stepPendulum, stepReturn, stepSpring, stretchPose, SWING, type Pendulum } from "@frontend/components/character/swing";

const deg = (r: number) => (r * 180) / Math.PI;

describe("pendulum", () => {
  it("settles from a throw into a gentle perpetual sway around the release point", () => {
    let p: Pendulum = { theta: 0, omega: releaseOmega(900, 150) };
    let maxEarly = 0;
    for (let i = 0; i < 60 * 3; i++) {
      p = stepPendulum(p, 1 / 60);
      maxEarly = Math.max(maxEarly, Math.abs(p.theta));
    }
    expect(deg(maxEarly)).toBeLessThanOrEqual(deg(SWING.maxTheta) + 0.5);
    for (let i = 0; i < 60 * 30; i++) p = stepPendulum(p, 1 / 60);
    let maxLate = 0,
      sum = 0;
    const N = 60 * 10;
    for (let i = 0; i < N; i++) {
      p = stepPendulum(p, 1 / 60);
      maxLate = Math.max(maxLate, Math.abs(p.theta));
      sum += p.theta;
    }
    expect(deg(maxLate)).toBeGreaterThan(0.5);
    expect(deg(maxLate)).toBeLessThan(2.5);
    expect(Math.abs(deg(sum / N))).toBeLessThan(0.5); // centred on the release point
  });

  it("stays perfectly still in idle mode", () => {
    expect(stepPendulum({ theta: 0.1, omega: 1 }, 0.016, true)).toEqual({ theta: 0, omega: 0 });
  });

  it("spring tilt returns to rest", () => {
    let s = { x: 0.2, v: 0 };
    for (let i = 0; i < 120; i++) s = stepSpring(s, 0, 1 / 60);
    expect(Math.abs(s.x)).toBeLessThan(0.01);
  });
});

describe("play mode", () => {
  const ax = 500;
  const place = (theta: number, len: number) => [ax - Math.sin(theta) * len, Math.cos(theta) * len];
  it("stretches the web so the buddy lands exactly under the cursor, in any direction", () => {
    for (const [x, y] of [[500, 300], [200, 150], [800, 40], [650, -120], [300, -60]]) {
      const { theta, len } = stretchPose(ax, x, y);
      const [px, py] = place(theta, len);
      expect(px).toBeCloseTo(x);
      expect(py).toBeCloseTo(y);
    }
  });
  it("springs back home with a little overshoot and settles within a few seconds", () => {
    const home = 120;
    let s = startReturn(420, 1.1, 0);
    let minLen = Infinity;
    let crossed = 0;
    let t = 0;
    for (; t < 8 && !returnSettled(s, home); t += 1 / 60) {
      const prev = s.ang.x;
      s = stepReturn(s, home, 1 / 60);
      minLen = Math.min(minLen, s.len.x);
      if (Math.sign(prev) !== Math.sign(s.ang.x)) crossed++;
    }
    expect(returnSettled(s, home)).toBe(true);
    expect(t).toBeLessThan(8);
    expect(minLen).toBeLessThan(home); // overshoots like elastic silk…
    expect(minLen).toBeGreaterThan(home - 60); // …but only a little
    expect(crossed).toBeGreaterThanOrEqual(2); // swings past the middle before settling
  });
  it("wraps a let-go above the anchor and turns a flick into a capped swing", () => {
    expect(Math.abs(startReturn(100, 3 * Math.PI - 0.2, 0).ang.x)).toBeLessThanOrEqual(Math.PI);
    expect(flickOmega(3000, 0, 0, 100)).toBeLessThan(0);
    expect(Math.abs(flickOmega(1e6, 0, 0, 100))).toBe(6);
  });
});
