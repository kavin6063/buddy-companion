// Pure pendulum + spring maths for the hanging buddy (kept framework-free so it can be unit tested).

export interface Pendulum {
  /** Angle in radians; positive = rotated clockwise around the web anchor. */
  theta: number;
  omega: number;
}

export const SWING = {
  /** Slow, calm swing period (s), independent of rope length so it always feels the same. */
  period: 3.6,
  /** Perpetual gentle sway amplitude (rad) ≈ 1.5°. */
  idleAmp: 0.026,
  /** Largest swing after a throw (rad) ≈ 14°. */
  maxTheta: 0.25,
  /** Damping for big swings (1/s): settles from a throw in ~10 s. */
  decay: 0.35,
  /** Pump strength that keeps the idle sway alive (1/s). */
  pump: 0.4,
};

const W0 = (2 * Math.PI) / SWING.period;
const H = 1 / 240;

/** Advances the pendulum by `dt` seconds. `still` holds the buddy motionless (idle mode). */
export function stepPendulum(p: Pendulum, dt: number, still = false): Pendulum {
  let { theta, omega } = p;
  if (still) return { theta: 0, omega: 0 };
  if (Math.hypot(theta, omega / W0) < 1e-4) omega = SWING.idleAmp * W0 * 0.3; // seed a tiny sway
  for (let t = 0; t < dt; t += H) {
    const h = Math.min(H, dt - t);
    const amp = Math.hypot(theta, omega / W0);
    // self-sustaining sway: damp above the idle amplitude, gently pump below it
    const c = amp > SWING.idleAmp ? SWING.decay : -SWING.pump * (1 - amp / SWING.idleAmp);
    omega += (-W0 * W0 * Math.sin(theta) - c * omega) * h;
    theta += omega * h;
  }
  return { theta, omega };
}

/** Converts a horizontal release speed (px/s) at the end of a rope into a starting swing. */
export function releaseOmega(vx: number, len: number): number {
  const omega = -vx / Math.max(40, len);
  const max = SWING.maxTheta * W0;
  return Math.max(-max, Math.min(max, omega));
}

export interface Spring {
  x: number;
  v: number;
}
/** Critically-damped-ish spring toward `target` (used for the body tilt while carried). */
export function stepSpring(s: Spring, target: number, dt: number, k = 60, d = 9): Spring {
  let { x, v } = s;
  for (let t = 0; t < dt; t += H) {
    const h = Math.min(H, dt - t);
    v += (k * (target - x) - d * v) * h;
    x += v * h;
  }
  return { x, v };
}

// ---------- play mode: stretch the web, let go, spring back ----------

/** Rig pose that puts the body's pivot at (x, y) on a web pinned at (ax, 0): any direction, even above the anchor. */
export function stretchPose(ax: number, x: number, y: number): { theta: number; len: number } {
  const dx = ax - x; // the rig places the body at (ax − sin θ·len, cos θ·len)
  return { theta: Math.atan2(dx, y), len: Math.hypot(dx, y) };
}

/** Angular speed (rad/s) from the cursor's velocity at the end of the web, capped so a flick can't spin it wildly. */
export function flickOmega(vx: number, vy: number, theta: number, len: number): number {
  const omega = -(vx * Math.cos(theta) + vy * Math.sin(theta)) / Math.max(40, len);
  return Math.max(-6, Math.min(6, omega));
}

export const RETURN = {
  /** Web length: stiff and slightly under-damped, so it overshoots a little like elastic silk. */
  lenK: 55,
  lenD: 7,
  /** Angle: softer and less damped, so the buddy swings past the middle a couple of times before settling. */
  angK: 9,
  angD: 1.5,
};

export interface ReturnState {
  len: Spring;
  ang: Spring;
}

/** Starts the spring-back from wherever the buddy was let go. The angle is wrapped to (−π, π]. */
export function startReturn(len: number, theta: number, omega: number): ReturnState {
  const wrapped = Math.atan2(Math.sin(theta), Math.cos(theta));
  return { len: { x: len, v: 0 }, ang: { x: wrapped, v: omega } };
}

export function stepReturn(s: ReturnState, homeLen: number, dt: number): ReturnState {
  return { len: stepSpring(s.len, homeLen, dt, RETURN.lenK, RETURN.lenD), ang: stepSpring(s.ang, 0, dt, RETURN.angK, RETURN.angD) };
}

/** Close enough to rest to hand back to the normal pendulum sway. */
export function returnSettled(s: ReturnState, homeLen: number): boolean {
  return Math.abs(s.len.x - homeLen) < 1.5 && Math.abs(s.len.v) < 12 && Math.abs(s.ang.x) < 0.06 && Math.abs(s.ang.v) < 0.25;
}

export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeOutBack = (t: number) => {
  const c1 = 1.4,
    c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
