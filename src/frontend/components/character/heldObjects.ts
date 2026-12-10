// What the buddy can hold in an action-reminder scene. A held value is either an emoji (rasterised at sprite
// resolution so it reads as pixel art next to the buddy) or "obj:<name>" for a hand-drawn prop. Adding a new prop
// is one entry in PROPS; the scene, arm and animation code don't change.
import { propObject, type PropObject } from "@lib/reminders";
import { bottleSprite, type HeldSprite } from "./bottleProp";
import { chargeSprite } from "./chargeProp";
import { signSprite } from "./signProp";
import { umbrellaSprite } from "./umbrellaProp";

/** The avatar-level held settings (config held_size / held_dx / held_dy). */
export interface HeldLook {
  size: number;
  dx: number;
  dy: number;
  /** Extra rotation in degrees on top of the pose's tilt; clockwise is positive. */
  rot: number;
}

export const HELD_LIMITS = { size: [0.5, 2.5], offset: 24 } as const;
export const DEFAULT_LOOK: HeldLook = { size: 1, dx: 0, dy: 0, rot: 0 };

/** Degrees folded into -180..180 (so ±15° steps wrap around instead of growing forever). */
export const wrapDeg = (d: number) => {
  const r = ((((d + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Parses and clamps the config strings; junk falls back to the defaults. */
export function heldLook(cfg: { held_size?: string; held_dx?: string; held_dy?: string; held_rot?: string } | null | undefined): HeldLook {
  const num = (v: string | undefined, d: number) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
  const o = HELD_LIMITS.offset;
  return {
    size: clamp(num(cfg?.held_size, 1), HELD_LIMITS.size[0], HELD_LIMITS.size[1]),
    dx: Math.round(clamp(num(cfg?.held_dx, 0), -o, o)),
    dy: Math.round(clamp(num(cfg?.held_dy, 0), -o, o)),
    rot: Math.round(wrapDeg(num(cfg?.held_rot, 0))),
  };
}

/** Built-in props by name; `size` is the user's size multiplier. */
const PROPS: Record<PropObject, (size: number) => HeldSprite> = {
  // the bottle is already big (taller than the buddy), so it grows more gently than emoji
  bottle: (size) => bottleSprite(Math.sqrt(size)),
  // the low-battery "plug me in" sign (power/battery.ts)
  sign_plug: (size) => signSprite(Math.sqrt(size)),
  // held up for a few seconds after every plug-in
  battery_charge: (size) => chargeSprite(Math.sqrt(size)),
  // rain (weather/look.ts)
  umbrella: (size) => umbrellaSprite(Math.sqrt(size)),
};

/** Emoji edge length in sprite pixels at size 1 (the buddy is ~56 px tall). */
export const EMOJI_PX = 20;
const OUTLINE: readonly [number, number, number] = [18, 19, 22];

/**
 * Turns a smooth emoji bitmap into pixel art: alpha snapped to on/off and a 1 px dark outline around it, like the
 * sprite. Returns a buffer 2 px larger on each axis (the outline needs room). Pure, so it is unit-tested.
 */
export function pixelize(src: Uint8ClampedArray, w: number, h: number): { data: Uint8ClampedArray; w: number; h: number } {
  const W = w + 2,
    H = h + 2;
  const out = new Uint8ClampedArray(W * H * 4);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] >= 110;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (on(x - 1, y - 1)) {
        const j = ((y - 1) * w + (x - 1)) * 4;
        out.set([src[j], src[j + 1], src[j + 2], 255], i);
      } else if (on(x - 2, y - 1) || on(x, y - 1) || on(x - 1, y - 2) || on(x - 1, y)) out.set([...OUTLINE, 255], i);
    }
  return { data: out, w: W, h: H };
}

const cache = new Map<string, HeldSprite | null>();

/** An emoji drawn at `px` sprite pixels; null when there's no canvas (tests / node). */
function emojiSprite(emoji: string, px: number): HeldSprite | null {
  const key = `${emoji}@${px}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let sprite: HeldSprite | null = null;
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `${Math.round(px * 0.9)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.fillText(emoji, px / 2, px / 2 + px * 0.06);
      const p = pixelize(ctx.getImageData(0, 0, px, px).data, px, px);
      // the hand grips the lower middle, so the object sits on top of the fist
      sprite = { ...p, grip: { x: p.w / 2, y: p.h * 0.82 }, scale: 1 };
    }
  }
  cache.set(key, sprite);
  return sprite;
}

/** The sprite for a held value at the user's size; falls back to `fallback` (the avatar default) and then a bell. */
export function heldSprite(value: string | null | undefined, size: number, fallback = "🔔"): HeldSprite | null {
  const v = value || fallback;
  const obj = propObject(v);
  if (obj) return PROPS[obj](size);
  return emojiSprite(v, Math.max(8, Math.round(EMOJI_PX * size))) ?? (v === fallback ? null : heldSprite(fallback, size, fallback));
}

/** Only the bottle has a drinking pose; anything else just celebrates. */
export const canDrink = (value: string | null | undefined) => propObject(value) === "bottle";
