import meta from "@assets/characters/buddy/animations.json";
import classicUrl from "@assets/characters/buddy/classic/sprites.png";
import noirUrl from "@assets/characters/buddy/noir/sprites.png";
import { avatars, ensureReady } from "../../services/api";

/** The spider buddy's poses (27 sheet rows). */
export type AnimName =
  | "idle"
  | "happy"
  | "thinking"
  | "sleep"
  | "alert"
  | "walk"
  | "sit"
  | "hang"
  | "curious"
  | "work"
  | "talk"
  | "jump"
  | "drag"
  | "hang_bottle"
  | "drink"
  | "walk_bottle"
  | "show_bottle"
  | "hang_happy"
  | "hang_curious"
  | "hang_alert"
  | "hang_think"
  | "hang_sleep"
  | "hang_talk"
  | "hang_sad"
  | "swing"
  | "swing_shoot"
  | "hang_laptop";

type BuiltinSuit = "classic" | "noir";
/** Built-in suits, or a user-uploaded avatar (`custom:<avatar id>`, or `custom:preview` while uploading). */
export type Suit = BuiltinSuit | `custom:${number}` | "custom:preview";

/** Where the head is on one frame (frame px): rows top..bottom, centre column, crown at the top when upright. */
export interface HeadBox {
  cx: number;
  top: number;
  bottom: number;
  upright: boolean;
}

interface AnimInfo {
  row: number;
  frames: number;
  fps: number;
  loop: boolean;
  /** One box per frame; accessories (headphones, scarf, shades) follow the bob with it. */
  head: HeadBox[];
}

type Pt = readonly [number, number];

export const SUITS: { id: BuiltinSuit; label: string }[] = [
  { id: "classic", label: "Classic red & blue" },
  { id: "noir", label: "Noir black & red" },
];

const URLS: Record<BuiltinSuit, string> = { classic: classicUrl, noir: noirUrl };
export const CLASSIC_SHEET_URL = classicUrl;

export const isSuit = (v: string): v is Suit => v === "classic" || v === "noir" || /^custom:(\d+|preview)$/.test(v);

const rgb = (c: number[]) => [c[0], c[1], c[2]] as const;
type RawArm = { fill: number[]; outline: number[]; band?: number[] };
/** Arm colours from animations.json as fixed RGB triples. */
function armColors(p: { hang: RawArm; stand: RawArm }) {
  const one = (a: RawArm) => ({ fill: rgb(a.fill), outline: rgb(a.outline), ...(a.band ? { band: rgb(a.band) } : {}) });
  return { hang: one(p.hang), stand: one(p.stand) };
}
type ArmColors = ReturnType<typeof armColors>;

/** Typed by assignment (no cast): tsc checks animations.json has every AnimName with the AnimInfo shape. */
const ANIMS: Record<AnimName, AnimInfo> = meta.animations;

const pt = (v: number[]): Pt => [v[0], v[1]];
/** Frame px of the web's end: the raised hand on the screen-wide swing frames, the top of the web elsewhere. */
const PIVOTS: Partial<Record<AnimName, Pt>> = { swing: pt(meta.pivots.swing), swing_shoot: pt(meta.pivots.swing_shoot) };
const WATER_PROP: Partial<Record<AnimName, { shoulder: Pt }>> = Object.fromEntries(
  Object.entries(meta.waterProp).map(([k, v]) => [k, { shoulder: pt(v.shoulder) }]),
);

/** The spider buddy's sheet spec; built-in suits and custom avatars all use this layout (AvatarStudio, analyzeSprite). */
export const SPRITE = {
  frameW: meta.frameWidth,
  frameH: meta.frameHeight,
  /** Sprite row where the feet touch the ground. */
  groundY: meta.groundY,
  /** Sprite row that rests on a window edge while sitting. */
  seatY: meta.seatY,
  /** Row where the web leaves the top of hang frames. */
  hangTopY: meta.hangTopY,
  /** Pivot column (CSS px = webX + 1, times scale) where the web meets the sprite. */
  webX: meta.webX + 1,
  anims: ANIMS,
  /** The eyes inside the head: first row counted from the neck end, rows tall, half the span across both eyes. */
  eyes: { offset: meta.eyes.offset, rows: meta.eyes.rows, half: meta.eyes.half },
  /** The head on a buddy-layout frame, mirrored when the sprite is flipped. */
  head(anim: AnimName, frame: number, flip = false): HeadBox {
    const boxes = ANIMS[anim].head;
    const h = boxes[Math.min(frame, boxes.length - 1)];
    return flip ? { ...h, cx: meta.frameWidth - 1 - h.cx } : h;
  },
  /** Where the web rope ends on a frame (frame px); mirrored horizontally when the sprite is flipped. */
  pivot(anim: AnimName, flip = false): Pt {
    const [x, y] = PIVOTS[anim] ?? [meta.webX + 1, 0];
    return [flip ? meta.frameWidth - x : x, y];
  },
  /** The free hand the next web shoots from, relative to the pivot (frame px, unflipped). */
  shootHand: { x: meta.hands.swing_shoot[0] - meta.pivots.swing_shoot[0], y: meta.hands.swing_shoot[1] - meta.pivots.swing_shoot[1] },
  /** Water scenes: where the app attaches the long arm holding the big bottle, per animation (frame px). */
  waterProp: WATER_PROP,
  /** That arm's colours per built-in buddy suit, for the hanging pose and the standing rig. */
  propColors: {
    classic: armColors(meta.propColors.classic),
    noir: armColors(meta.propColors.noir),
  } satisfies Record<BuiltinSuit, unknown>,
};

/** The bottle arm's colours for a suit; custom avatars get no drawn arm. */
export function propColorsFor(suit: Suit): ArmColors | null {
  if (suit === "classic" || suit === "noir") return SPRITE.propColors[suit];
  return null;
}

const cache = new Map<Suit, Promise<HTMLImageElement>>();
/** Rows actually present in each loaded sheet (older custom avatars have fewer). */
const sheetRows = new Map<Suit, number>();
const previewUrls = new Map<Suit, string>();

function imageFrom(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function sheetUrl(suit: Suit): Promise<string> {
  if (suit === "classic" || suit === "noir") return URLS[suit];
  const preview = previewUrls.get(suit);
  if (preview) return preview;
  const id = Number(suit.slice("custom:".length));
  if (!Number.isFinite(id)) return URLS.classic;
  await ensureReady();
  return (await avatars.sprite(id)) ?? URLS.classic;
}

export function loadSheet(suit: Suit = "classic"): Promise<HTMLImageElement> {
  let p = cache.get(suit);
  if (!p) {
    p = sheetUrl(suit)
      .then(imageFrom)
      .catch(() => imageFrom(URLS.classic))
      .then((img) => (sheetRows.set(suit, Math.floor(img.height / SPRITE.frameH)), img));
    cache.set(suit, p);
  }
  return p;
}

/** Drops a cached sheet, e.g. after a custom avatar is deleted. */
export function evictSheet(suit: Suit) {
  cache.delete(suit);
  sheetRows.delete(suit);
}

/** Falls back to a pose the sheet has: short custom sheets get hang or idle for the rows they lack. */
export function resolveAnim(anim: AnimName, suit: Suit): AnimName {
  const rows = sheetRows.get(suit);
  if (rows == null || ANIMS[anim].row < rows) return anim;
  return anim.startsWith("hang") || anim.startsWith("swing") ? "hang" : "idle";
}

/** True once the suit's sheet is loaded and really has this animation's row. */
export function sheetHasAnim(anim: AnimName, suit: Suit): boolean {
  const rows = sheetRows.get(suit);
  return rows != null && ANIMS[anim].row < rows;
}

/** Points `custom:preview` at a not-yet-saved sheet (object or data URL) so PixelCanvas can animate it. */
export function setPreviewSheet(url: string | null) {
  evictSheet("custom:preview");
  if (url) previewUrls.set("custom:preview", url);
  else previewUrls.delete("custom:preview");
}

export function frameAt(anim: AnimName, elapsedMs: number): number {
  const a = ANIMS[anim];
  const f = Math.floor((elapsedMs / 1000) * a.fps);
  return a.loop ? f % a.frames : Math.min(f, a.frames - 1);
}

/** Sleeping pose on the web. */
export function isSleepAnim(anim: AnimName): boolean {
  return anim === "hang_sleep";
}

/** Working pose (the laptop). */
export function isWorkAnim(anim: AnimName): boolean {
  return anim === "hang_laptop";
}

/** Whether Stay still freezes this pose on its first frame: resting poses hold still so the character doesn't fidget. */
export function holdStill(anim: AnimName, stayStill: boolean): boolean {
  return stayStill && (anim === "hang" || isWorkAnim(anim));
}
