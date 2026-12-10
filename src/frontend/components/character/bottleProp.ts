// The action-reminder prop: the buddy's outstretched arm holding an object (a held emoji, or the big pixel-art
// water bottle that flicks droplets, modelled on the "Chibi Masked Sprite with Water Bottle" reference). Pure: it
// renders into an RGBA buffer in sprite pixels; HeldProp.tsx scales that onto a canvas next to the sprite.
// What can be held lives in heldProp.ts.

export type RGB = readonly [number, number, number];

/** The buffer covers this box in frame pixels (the sprite frame itself is 0..64 × 0..64). */
export const PROP_BOX = { x0: -40, y0: -90, w: 180, h: 170 };

// ---------- the bottle ----------

const BOTTLE_COLORS: Record<string, RGB> = {
  k: [18, 19, 22], // cap / loop outline
  d: [46, 48, 56], // cap
  D: [88, 92, 104], // cap highlight
  m: [200, 214, 228], // collar
  o: [22, 62, 132], // body outline
  a: [226, 244, 255], // clear plastic above the water
  A: [182, 218, 244], // clear plastic, shaded side
  M: [140, 206, 255], // water surface
  b: [72, 166, 240], // water
  h: [168, 220, 255], // shine
  B: [44, 124, 206], // water, shaded side
  w: [255, 255, 255], // bubbles / glints
};

const BW = 21; // body x 0..17, carry loop to x 20
const BH = 66;
const BUBBLES = [
  [6, 24], [7, 25], [11, 30], [5, 36], [12, 42], [12, 43], [8, 48], [10, 54], [6, 59], [11, 61],
];

/** The bottle as rows of colour keys ("." = empty). Tall sports bottle: cap with a carry loop, clear top, blue water. */
export function bottleGrid(): string[] {
  const g = Array.from({ length: BH }, () => Array<string>(BW).fill("."));
  const set = (x: number, y: number, c: string) => x >= 0 && x < BW && y >= 0 && y < BH && (g[y][x] = c);
  // cap (x 3..14, rows 0..7) with a highlight row
  for (let y = 0; y <= 7; y++)
    for (let x = 3; x <= 14; x++) {
      const edge = y === 0 || y === 7 || x === 3 || x === 14;
      if ((y === 0 && (x === 3 || x === 14)) || (y === 7 && (x === 3 || x === 14))) continue; // rounded corners
      set(x, y, edge ? "k" : y === 1 || y === 2 ? "D" : "d");
    }
  // carry loop on the right (ring x 14..20, rows 0..6)
  for (let y = 0; y <= 6; y++)
    for (let x = 15; x <= 20; x++) {
      const ring = !(x >= 16 && x <= 18 && y >= 2 && y <= 4);
      const corner = (y === 0 || y === 6) && x === 20;
      if (ring && !corner) set(x, y, x === 15 || x === 20 || y === 0 || y === 6 || x === 19 || y === 5 || y === 1 ? "k" : "d");
    }
  // collar
  for (let x = 2; x <= 15; x++) for (const y of [8, 9]) set(x, y, x === 2 || x === 15 ? "k" : "m");
  // body (x 0..17, rows 10..65), rounded shoulders and base
  for (let y = 10; y < BH; y++)
    for (let x = 0; x <= 17; x++) {
      const top = y === 10,
        bottom = y === BH - 1;
      if ((top || bottom) && (x === 0 || x === 17)) continue;
      const edge = top || bottom || x === 0 || x === 17;
      if (edge) {
        set(x, y, "o");
        continue;
      }
      let c: string;
      if (y <= 17) c = x <= 3 ? "w" : x >= 15 ? "A" : "a";
      else if (y === 18) c = "M";
      else c = x >= 2 && x <= 3 ? "h" : x >= 14 ? "B" : "b";
      set(x, y, c);
    }
  for (const [x, y] of BUBBLES) set(x, y, "w");
  return g.map((r) => r.join(""));
}

/** Where the hand grips the bottle, in bottle-grid coordinates (lower part of the body). */
export const GRIP = { x: 9, y: 54 };

// ---------- droplets ----------

const DROP = ["..o..", ".oLo.", ".oLo.", "oLwLo", "oLLLo", "oLLLo", ".ooo."];
const DROP_COLORS: Record<string, RGB> = { o: [31, 111, 214], L: [143, 211, 255], w: [255, 255, 255] };
export const DROP_LIFE = 0.9;
const MAX_DROPS = 24;
const GRAVITY = 260; // frame px / s²

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
}

// ---------- poses ----------

export type PropAnim = "hang_bottle" | "drink" | "walk_bottle" | "show_bottle";
export const isPropAnim = (a: string): a is PropAnim => a === "hang_bottle" || a === "drink" || a === "walk_bottle" || a === "show_bottle";

/** Where the hand holds the bottle (frame px) and how it moves: lean in degrees, clockwise = top tilts right. */
export const POSES: Record<PropAnim, { hand: [number, number]; lean: number; motion: "wave" | "drink" | "carry"; arm: "hang" | "stand" }> = {
  hang_bottle: { hand: [70, 22], lean: 18, motion: "wave", arm: "hang" },
  // tipped so the cap reaches his mouth (by the neck, since he hangs upside down)
  drink: { hand: [84, 44], lean: -75, motion: "drink", arm: "hang" },
  walk_bottle: { hand: [57, 24], lean: 12, motion: "carry", arm: "stand" },
  show_bottle: { hand: [56, 20], lean: 18, motion: "wave", arm: "stand" },
};

const DEG = Math.PI / 180;

/** Bottle angle (radians) at time t (s): waving ±12° at ~1.6 Hz, a small wobble while drinking, a gentle sway while walking. */
export function propAngle(anim: PropAnim, t: number, still = false): number {
  const { lean, motion } = POSES[anim];
  if (still) return lean * DEG;
  const swing = motion === "wave" ? 12 * Math.sin(2 * Math.PI * 1.6 * t) : motion === "drink" ? 6 * Math.sin(2 * Math.PI * 1.1 * t) : 4 * Math.sin(2 * Math.PI * 2.5 * t);
  return (lean + swing) * DEG;
}

/** Rotates object point (gx, gy) around its grip by `angle` (scaled by `size`) and places the grip at `hand`. */
export function toFrame(gx: number, gy: number, hand: readonly [number, number], angle: number, grip: { x: number; y: number } = GRIP, size = 1): [number, number] {
  const dx = (gx - grip.x) * size,
    dy = (gy - grip.y) * size;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [hand[0] + dx * c - dy * s, hand[1] + dx * s + dy * c];
}

/**
 * Moves droplets (gravity, ageing, removal) and spawns new ones: a little burst from the cap each time a wave
 * changes direction, a pour while drinking, an occasional drip otherwise.
 */
export function stepDrops(
  drops: Drop[],
  dt: number,
  ctx: { anim: PropAnim; t: number; prevAngle: number; angle: number; prevSpin: number; rng?: () => number; offset?: readonly [number, number]; size?: number },
): { drops: Drop[]; spin: number } {
  const rng = ctx.rng ?? Math.random;
  const out = drops
    .map((d) => {
      const vy = d.vy + GRAVITY * dt; // gravity first, so a drop starts moving on its first step
      return { x: d.x + d.vx * dt, y: d.y + vy * dt, vx: d.vx * Math.pow(0.6, dt), vy, age: d.age + dt };
    })
    .filter((d) => d.age < DROP_LIFE);
  const { motion } = POSES[ctx.anim];
  const hand = heldAt(ctx.anim, ctx.offset);
  const size = ctx.size ?? 1;
  const spin = ctx.angle - ctx.prevAngle;
  // drops leave from the cap or from somewhere along the upper half of the bottle's sides
  const from = (onSides: boolean): [number, number] =>
    onSides
      ? toFrame(rng() < 0.5 ? -2 : 20, 4 + rng() * 26, hand, ctx.angle, GRIP, size)
      : toFrame(8.5 + (rng() - 0.5) * 8, 0, hand, ctx.angle, GRIP, size);
  const spawn = (n: number, dir: number, up: number, onSides = false) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = from(onSides);
      out.push({ x, y, vx: dir * (25 + rng() * 40) + (rng() - 0.5) * 30, vy: -up - rng() * 25, age: 0 });
    }
  };
  if (motion === "wave") {
    // a little splash each time the wave turns, plus a light sprinkle around the bottle
    if (Math.sign(spin) !== Math.sign(ctx.prevSpin) && ctx.prevSpin !== 0) spawn(4, Math.sign(ctx.prevSpin), 45);
    if (rng() < dt * 7) spawn(1, rng() < 0.5 ? -1 : 1, 30, true);
  } else if (motion === "drink" && rng() < dt * 14) spawn(1, -0.3, -10);
  else if (motion === "carry" && rng() < dt * 2.5) spawn(1, 0, 10, true);
  return { drops: out.slice(-MAX_DROPS), spin };
}

// ---------- rendering ----------

export interface ArmColors {
  fill: RGB;
  outline: RGB;
  band?: RGB;
}

/** An object the hand can hold: an RGBA image with the point the hand grips, drawn `scale`× (nearest pixel). */
export interface HeldSprite {
  w: number;
  h: number;
  /** RGBA, w × h. */
  data: Uint8ClampedArray;
  grip: { x: number; y: number };
  scale: number;
  /** Flick water droplets (the bottle). */
  drops?: boolean;
}

export interface PropFrame {
  anim: PropAnim;
  shoulder: readonly [number, number];
  angle: number;
  drops: Drop[];
  /** null = no arm (custom avatars): the object floats where the hand would be. */
  arm: ArmColors | null;
  held: HeldSprite;
  /** Where the grip sits relative to the hand (frame px). */
  offset?: readonly [number, number];
}

/** Where the held object's grip goes for a pose: the hand plus the user's offset. */
export function heldAt(anim: PropAnim, offset: readonly [number, number] = [0, 0]): [number, number] {
  const [hx, hy] = POSES[anim].hand;
  return [hx + offset[0], hy + offset[1]];
}

/** The bottle grid as a held sprite. */
export function bottleSprite(scale = 1): HeldSprite {
  const g = bottleGrid();
  const data = new Uint8ClampedArray(BW * BH * 4);
  g.forEach((row, y) =>
    [...row].forEach((k, x) => {
      if (k === ".") return;
      const c = BOTTLE_COLORS[k];
      data.set([c[0], c[1], c[2], 255], (y * BW + x) * 4);
    }),
  );
  return { w: BW, h: BH, data, grip: GRIP, scale, drops: true };
}

/** Draws arm → held object → hand → droplets into `buf` (RGBA, PROP_BOX.w × PROP_BOX.h, cleared first). */
export function renderProp(buf: Uint8ClampedArray, f: PropFrame): void {
  buf.fill(0);
  const { x0, y0, w, h } = PROP_BOX;
  const put = (fx: number, fy: number, c: RGB, a = 255) => {
    const x = Math.round(fx - x0),
      y = Math.round(fy - y0);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
    buf[i + 3] = a;
  };
  const hand = POSES[f.anim].hand;
  const [sx, sy] = f.shoulder;
  const arm = f.arm;

  // the arm: a thick outlined capsule from the shoulder to the hand (a band stripe on the standing suit)
  const len = Math.hypot(hand[0] - sx, hand[1] - sy) || 1;
  const along = (x: number, y: number) => Math.max(0, Math.min(1, ((x - sx) * (hand[0] - sx) + (y - sy) * (hand[1] - sy)) / (len * len)));
  const dist = (x: number, y: number) => {
    const t = along(x, y);
    return Math.hypot(x - (sx + (hand[0] - sx) * t), y - (sy + (hand[1] - sy) * t));
  };
  const R = 3;
  if (arm)
  for (let y = Math.floor(Math.min(sy, hand[1]) - R - 1); y <= Math.max(sy, hand[1]) + R + 1; y++)
    for (let x = Math.floor(Math.min(sx, hand[0]) - R - 1); x <= Math.max(sx, hand[0]) + R + 1; x++) {
      const d = dist(x + 0.5, y + 0.5);
      if (d > R) continue;
      const t = along(x + 0.5, y + 0.5);
      put(x, y, d > R - 1 ? arm.outline : arm.band && t > 0.45 && t < 0.6 ? arm.band : arm.fill);
    }

  // the object, rotated around its grip by inverse mapping (crisp pixels, no holes)
  const o = f.held;
  const [ax, ay] = heldAt(f.anim, f.offset);
  const c = Math.cos(-f.angle),
    s = Math.sin(-f.angle);
  const reach = Math.hypot(o.w, o.h) * o.scale + 2;
  for (let y = Math.floor(ay - reach); y <= ay + reach; y++)
    for (let x = Math.floor(ax - reach); x <= ax + reach; x++) {
      const dx = (x + 0.5 - ax) / o.scale,
        dy = (y + 0.5 - ay) / o.scale;
      const gx = Math.floor(o.grip.x + dx * c - dy * s),
        gy = Math.floor(o.grip.y + dx * s + dy * c);
      if (gx < 0 || gy < 0 || gx >= o.w || gy >= o.h) continue;
      const i = (gy * o.w + gx) * 4;
      if (o.data[i + 3] > 0) put(x, y, [o.data[i], o.data[i + 1], o.data[i + 2]], o.data[i + 3]);
    }

  // the hand wrapped around the object
  if (arm)
  for (let y = Math.floor(hand[1] - 5); y <= hand[1] + 5; y++)
    for (let x = Math.floor(hand[0] - 5); x <= hand[0] + 5; x++) {
      const d = Math.hypot(x + 0.5 - hand[0], y + 0.5 - hand[1]);
      if (d <= 3.6) put(x, y, d > 2.6 ? arm.outline : arm.fill);
    }

  // droplets fade out at the end of their life
  for (const d of f.drops) {
    const a = Math.round(255 * Math.min(1, Math.max(0, (DROP_LIFE - d.age) / 0.3)));
    DROP.forEach((row, j) => [...row].forEach((k, i) => k !== "." && put(d.x - 2 + i, d.y - 3 + j, DROP_COLORS[k], a)));
  }
}
