// Screen-wide web swinging, kept framework-free so it can be unit tested. Window px throughout; the rope
// convention matches the rig: the held hand sits at anchor + (−sin θ·len, cos θ·len).
import { flickOmega, lerp, releaseOmega } from "./swing";

export interface Vec {
  x: number;
  y: number;
}

/** Window size plus the sprite's on-screen size and scale, and the random source (injectable for tests). */
export interface TraverseEnv {
  w: number;
  h: number;
  W: number;
  H: number;
  scale: number;
  rng: () => number;
}

/** A web being shot (`to` is where it attaches) or let go (`to` is the old anchor it slackens back to). */
export interface Shot {
  to: Vec;
  /** Seconds since it started. */
  t: number;
  dur: number;
}

/** shoot: still on the old rope while the new web flies; swing: on the rope; fly: between ropes, ballistic. */
export type TraversePhase = "shoot" | "swing" | "fly";

export interface Traverse {
  /** −1 = travelling left (the sprite as drawn, right hand on the web); 1 = travelling right (mirrored). */
  dir: -1 | 1;
  phase: TraversePhase;
  anchor: Vec;
  len: number;
  theta: number;
  omega: number;
  /** The held hand's position and velocity; kept current in every phase. */
  body: Vec;
  vel: Vec;
  shot: Shot | null;
  released: Shot | null;
  /** Swings still to start; the burst lands at the bottom of the last one. */
  swingsLeft: number;
  /** Rope angle past the bottom (rad) where this swing lets go. */
  releaseAt: number;
  /** Set once the burst is over: the top-anchored rope to hand back to the normal sway. */
  landing: { ax: number; len: number; omega: number } | null;
}

export const TRAVERSE = {
  /** Gravity (px/s²): a 350px rope swings with a ~3s period. Screen distances, so independent of the sprite size. */
  g: 1400,
  /** Energy lost per second on the rope (1/s). */
  damping: 0.06,
  /** Time for a shot web to reach its target, and for a released one to go slack. */
  shotMs: 180,
  releaseMs: 260,
  /** Horizontal distance to the next anchor (px); a swing covers about twice this. */
  reach: [180, 320] as const,
  /** How far above the body the next anchor goes, as a multiple of the reach (keeps ropes short and swings tight). */
  rise: [0.9, 1.2] as const,
  /** The band of the screen the anchors stay in (fractions of its height). */
  height: [0.05, 0.35] as const,
  /** Let go this far past the bottom of the swing (rad): high on the far side, still rising. */
  release: [0.6, 0.85] as const,
  /** The last swing of a burst lands at its high point, or here at the latest (rad). */
  landAt: 1.0,
  swings: [3, 6] as const,
};
const STEP = 1 / 240;

const pick = (rng: () => number, [a, b]: readonly [number, number]) => a + rng() * (b - a);
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where the held hand is on the rope. */
export const ropeBody = (anchor: Vec, len: number, theta: number): Vec => ({ x: anchor.x - Math.sin(theta) * len, y: anchor.y + Math.cos(theta) * len });
/** Its velocity along the rope's tangent. */
export const ropeVel = (len: number, theta: number, omega: number): Vec => ({ x: -Math.cos(theta) * len * omega, y: -Math.sin(theta) * len * omega });

/**
 * The next anchor: ahead in `dir`, above the body within the upper band of the screen, and close enough that the
 * whole swing stays on screen (its bottom above the floor, its far side inside the edges). Near an edge the
 * direction flips, so the buddy bounces between the screen edges.
 */
export function pickTarget(body: Vec, dir: -1 | 1, env: TraverseEnv): { to: Vec; dir: -1 | 1 } {
  const margin = env.W / 2 + 8;
  const floor = env.h - env.H - 4;
  const want = pick(env.rng, TRAVERSE.reach);
  const band = [Math.max(8, TRAVERSE.height[0] * env.h), TRAVERSE.height[1] * env.h];
  const y = Math.max(band[0], Math.min(band[1], body.y - 20, body.y - pick(env.rng, TRAVERSE.rise) * want));
  const farSin = Math.sin(TRAVERSE.release[1]);
  const inside = (x: number) => x >= margin && x <= env.w - margin;
  const attempt = (d: -1 | 1) => {
    let x = body.x + d * want;
    for (let i = 0; i < 12; i++) {
      const len = dist({ x, y }, body);
      if (inside(x) && inside(x + d * len * farSin) && y + len <= floor) break;
      x -= d * want * 0.1; // shorten the shot until the swing fits
    }
    return { x, reach: Math.abs(x - body.x) };
  };
  let d = dir;
  let best = attempt(d);
  if (best.reach < 0.5 * want) {
    const other = d === 1 ? -1 : 1;
    const alt = attempt(other);
    if (alt.reach > best.reach) {
      d = other;
      best = alt;
    }
  }
  return { to: { x: best.x, y }, dir: d };
}

/**
 * Hooks the body onto a rope from `anchor`, keeping its momentum. The web also tugs: the swing always has enough
 * energy to reach its release angle on the far side, so a burst never fizzles into a dangle.
 */
function attach(t: Traverse, anchor: Vec, env: TraverseEnv): void {
  const len = Math.max(40, dist(anchor, t.body));
  const theta = Math.atan2(anchor.x - t.body.x, t.body.y - anchor.y);
  t.anchor = anchor;
  t.len = len;
  t.theta = theta;
  t.phase = "swing";
  t.swingsLeft--;
  t.releaseAt = pick(env.rng, TRAVERSE.release);
  const forward = -t.dir; // the sign of omega that carries the body in the travel direction
  const need = Math.sqrt(Math.max(0, (2 * TRAVERSE.g * (Math.cos(theta) - Math.cos(t.releaseAt))) / len)) * 1.08;
  const omega = flickOmega(t.vel.x, t.vel.y, theta, len);
  t.omega = omega * forward < need ? forward * need : omega;
}

/** Where the body will be when a web shot now lands. */
const predicted = (t: Traverse): Vec => {
  const d = TRAVERSE.shotMs / 1000;
  return { x: t.body.x + t.vel.x * d, y: t.body.y + t.vel.y * d + 0.5 * TRAVERSE.g * d * d };
};

/** Starts a burst from the rope the buddy is hanging on now: `body` is its held hand, moving at `vel`. */
export function startTraverse(anchor: Vec, body: Vec, vel: Vec, env: TraverseEnv): Traverse {
  const len = Math.max(40, dist(anchor, body));
  const theta = Math.atan2(anchor.x - body.x, body.y - anchor.y);
  const t: Traverse = {
    dir: -1,
    phase: "shoot",
    anchor,
    len,
    theta,
    omega: flickOmega(vel.x, vel.y, theta, len),
    body,
    vel,
    shot: null,
    released: null,
    swingsLeft: Math.round(pick(env.rng, TRAVERSE.swings)),
    releaseAt: pick(env.rng, TRAVERSE.release),
    landing: null,
  };
  const next = pickTarget(body, t.dir, env);
  t.dir = next.dir;
  t.shot = { to: next.to, t: 0, dur: TRAVERSE.shotMs / 1000 };
  return t;
}

function stepRope(t: Traverse, dt: number): void {
  const g = TRAVERSE.g;
  for (let s = 0; s < dt; s += STEP) {
    const h = Math.min(STEP, dt - s);
    t.omega += (-(g / t.len) * Math.sin(t.theta) - TRAVERSE.damping * t.omega) * h;
    t.theta += t.omega * h;
  }
  t.body = ropeBody(t.anchor, t.len, t.theta);
  t.vel = ropeVel(t.len, t.theta, t.omega);
}

/** Advances the burst by `dt` seconds (mutates and returns `t`). */
export function stepTraverse(t: Traverse, dt: number, env: TraverseEnv): Traverse {
  if (t.landing) return t;
  if (t.released) {
    t.released.t += dt;
    if (t.released.t >= t.released.dur) t.released = null;
  }
  if (t.phase === "shoot" || t.phase === "swing") {
    stepRope(t, dt);
    if (t.phase === "shoot" && t.shot) {
      t.shot.t += dt;
      if (t.shot.t >= t.shot.dur) {
        t.released = { to: t.anchor, t: 0, dur: TRAVERSE.releaseMs / 1000 };
        attach(t, t.shot.to, env);
        t.shot = null;
      }
      return t;
    }
    // past the bottom, heading in the travel direction
    const ahead = t.theta * -t.dir;
    const peaked = ahead > 0 && t.omega * -t.dir <= 0;
    if (t.swingsLeft <= 0) {
      // the last swing: hang on until the high point, then hang from the top edge right there
      if (peaked || ahead >= TRAVERSE.landAt) {
        const len = Math.max(40, t.body.y);
        t.landing = { ax: t.body.x, len, omega: releaseOmega(t.vel.x, len) };
      }
      return t;
    }
    if (ahead >= t.releaseAt || peaked) {
      const next = pickTarget(predicted(t), t.dir, env);
      t.dir = next.dir;
      t.shot = { to: next.to, t: 0, dur: TRAVERSE.shotMs / 1000 };
      t.released = { to: t.anchor, t: 0, dur: TRAVERSE.releaseMs / 1000 };
      t.phase = "fly";
    }
    return t;
  }
  // fly: ballistic until the new web lands
  const g = TRAVERSE.g;
  t.vel = { x: t.vel.x, y: t.vel.y + g * dt };
  t.body = { x: t.body.x + t.vel.x * dt, y: t.body.y + t.vel.y * dt };
  if (t.shot) {
    t.shot.t += dt;
    if (t.shot.t >= t.shot.dur) {
      attach(t, t.shot.to, env);
      t.shot = null;
    }
  }
  return t;
}

/** The body's rotation on screen: along the rope, or a lean into the motion while flying. */
export function bodyRotation(t: Traverse): number {
  if (t.phase === "fly") return Math.max(-0.35, Math.min(0.35, -t.vel.x * 0.0006));
  return t.theta;
}

/** A point given in sprite px relative to the held hand, placed on screen for a body at `body` rotated by `rot`. */
export function fromHand(body: Vec, rot: number, offset: Vec, scale: number, flip: boolean): Vec {
  const ox = (flip ? -offset.x : offset.x) * scale;
  const oy = offset.y * scale;
  return { x: body.x + ox * Math.cos(rot) - oy * Math.sin(rot), y: body.y + ox * Math.sin(rot) + oy * Math.cos(rot) };
}

/** The far end of a web being shot from `hand`: grows toward the target. */
export function shotEnd(shot: Shot, hand: Vec): Vec {
  const p = Math.min(1, shot.t / shot.dur);
  const e = 1 - (1 - p) ** 2;
  return { x: lerp(hand.x, shot.to.x, e), y: lerp(hand.y, shot.to.y, e) };
}

/** A released web: still pinned at its anchor, its loose end drifting back from `hand` toward it as it fades. */
export function releasedEnd(rel: Shot, hand: Vec): { at: Vec; opacity: number } {
  const p = Math.min(1, rel.t / rel.dur);
  return { at: { x: lerp(hand.x, rel.to.x, p * 0.6), y: lerp(hand.y, rel.to.y, p * 0.6) }, opacity: 1 - p };
}
