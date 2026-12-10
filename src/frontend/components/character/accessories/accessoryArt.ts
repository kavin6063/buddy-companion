// Pixel art for the wearable slots, drawn around a frame's HeadBox so it follows every pose and bob. Pure: `put`
// receives frame-pixel coordinates and an RGB colour, so the drawing is unit tested without a canvas.
import { SPRITE, type HeadBox } from "../SpriteAnimations";

export type RGB = readonly [number, number, number];
export type Put = (x: number, y: number, c: RGB) => void;

const INK: RGB = [18, 19, 22];
/** Headphone greys, dark to light. */
const CHARCOAL: RGB = [54, 57, 66];
const SLATE: RGB = [88, 92, 104];
const MID_GREY: RGB = [132, 136, 148];
const LIGHT_GREY: RGB = [184, 188, 198];
const HIGHLIGHT: RGB = [226, 229, 236];
/** Mirrored "sunset" lenses, top to bottom: pink, coral, orange, gold. */
const LENS_ROWS: RGB[] = [
  [236, 72, 153],
  [248, 104, 120],
  [251, 146, 60],
  [250, 204, 21],
];
const LENS_SHINE: RGB = [255, 245, 250];
const WOOL: RGB = [214, 68, 60];
const WOOL_STRIPE: RGB = [246, 206, 96];

type Eyes = typeof SPRITE.eyes;

/** The eye band's rows on this frame (the eyes sit a fixed distance from the neck end of the head). */
export function eyeRows(h: HeadBox, eyes: Eyes = SPRITE.eyes): { top: number; bottom: number } {
  const rows = h.bottom - h.top + 1;
  const { offset, rows: eyeH } = eyes;
  const top = h.upright ? h.top + (rows - offset - eyeH) : h.top + offset;
  return { top, bottom: top + eyeH - 1 };
}

const fillRect = (put: Put, x0: number, y0: number, w: number, h: number, c: RGB) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, c);
};

const CUP_W = 6;
const CUP_H = 11;

/** One ear cup, `outer` = the side away from the head; shaded charcoal → slate with a light rim and a cushion. */
function drawCup(put: Put, x0: number, y0: number, outerLeft: boolean): void {
  // columns from the outside in: outline, shell, shell, shell, rim, cushion
  const cols: RGB[] = [INK, CHARCOAL, SLATE, SLATE, LIGHT_GREY, MID_GREY];
  for (let c = 0; c < CUP_W; c++) {
    const x = outerLeft ? x0 + c : x0 + CUP_W - 1 - c;
    for (let r = 0; r < CUP_H; r++) {
      const edge = r === 0 || r === CUP_H - 1;
      const corner = edge && (c === 0 || c === CUP_W - 1);
      if (corner) continue; // rounded corners
      put(x, y0 + r, edge ? INK : r >= CUP_H - 3 && c >= 1 && c <= 3 ? CHARCOAL : cols[c]);
    }
    if (c === CUP_W - 1) {
      put(x, y0 + 1, INK);
      put(x, y0 + CUP_H - 2, INK);
    }
  }
  // highlight on the top outer corner, a speaker-grille dot in the middle of the shell
  const hx = outerLeft ? x0 + 1 : x0 + CUP_W - 2;
  put(hx, y0 + 1, HIGHLIGHT);
  put(hx, y0 + 2, HIGHLIGHT);
  put(outerLeft ? hx + 1 : hx - 1, y0 + 1, LIGHT_GREY);
  const gx = outerLeft ? x0 + 2 : x0 + CUP_W - 3;
  put(gx, y0 + 5, INK);
  put(gx, y0 + 6, CHARCOAL);
}

/** Grey over-ear headphones: shaded cups level with the eyes and a padded 3px band over the crown. */
export function drawHeadphones(put: Put, h: HeadBox, eyeSpec: Eyes = SPRITE.eyes): void {
  const eyes = eyeRows(h, eyeSpec);
  const cy = Math.round((eyes.top + eyes.bottom) / 2);
  const half = eyeSpec.half + 4; // the cups sit just outside the face
  const y0 = cy - Math.floor(CUP_H / 2);
  const leftX = h.cx - half - CUP_W + 1;
  const rightX = h.cx + half;
  // the band leaves the cups at their crown-side end and arcs over the crown
  const crown = h.upright ? h.top : h.bottom;
  const dir = h.upright ? -1 : 1;
  const attach = h.upright ? y0 : y0 + CUP_H - 1;
  const rx = half + 1;
  const ry = Math.abs(crown + dir * 3 - attach);
  // concentric half-ellipses, outside in: outline, slate core, light highlight on the inner edge, inner outline
  const rings: [number, RGB][] = [
    [1.5, INK],
    [0.5, SLATE],
    [-0.5, LIGHT_GREY],
    [-1.5, INK],
  ];
  for (const [off, col] of rings) {
    const a = rx + off;
    const b = ry + off;
    const steps = Math.ceil((a + b) * 3);
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI;
      const x = Math.round(h.cx - 0.5 + a * Math.cos(t));
      const y = Math.round(attach + dir * b * Math.sin(t));
      // the padded section over the crown: mid grey with stitched highlights
      const crownPad = Math.abs(Math.cos(t)) < 0.32 && col === SLATE;
      put(x, y, crownPad ? (x % 3 === 0 ? HIGHLIGHT : MID_GREY) : col);
    }
  }
  drawCup(put, leftX, y0, true);
  drawCup(put, rightX, y0, false);
  // metal yokes where the band meets each cup
  for (const x of [leftX + 2, rightX + CUP_W - 3]) {
    put(x, attach + dir, LIGHT_GREY);
    put(x + 1, attach + dir, HIGHLIGHT);
    put(x, attach + dir * 2, INK);
    put(x + 1, attach + dir * 2, INK);
  }
}

/** Mirrored sunset lenses over both eyes, a dark frame and bridge, and a glint on each lens. */
export function drawSunglasses(put: Put, h: HeadBox, eyeSpec: Eyes = SPRITE.eyes): void {
  const eyes = eyeRows(h, eyeSpec);
  const lensTop = eyes.top + 2;
  const lensH = Math.max(4, eyes.bottom - eyes.top - 5);
  const half = eyeSpec.half;
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? h.cx - half + 1 : h.cx + 2;
    const w = half - 3;
    fillRect(put, x0, lensTop, w, lensH, INK);
    const inner = lensH - 2;
    for (let r = 0; r < inner; r++) {
      const c = LENS_ROWS[Math.min(LENS_ROWS.length - 1, Math.floor((r / inner) * LENS_ROWS.length))];
      fillRect(put, x0 + 1, lensTop + 1 + r, w - 2, 1, c);
    }
    // a diagonal glint, like light catching a mirror
    put(x0 + 2, lensTop + 1, LENS_SHINE);
    put(x0 + 3, lensTop + 1, LENS_SHINE);
    put(x0 + 2, lensTop + 2, LENS_SHINE);
  }
  fillRect(put, h.cx - 1, lensTop + 2, 3, 2, INK);
  // arms back towards the ears
  fillRect(put, h.cx - half - 2, lensTop + 2, 3, 2, INK);
  fillRect(put, h.cx + half - 1, lensTop + 2, 3, 2, INK);
}

/** A striped scarf around the neck end of the head, with a tail trailing down one side. */
export function drawScarf(put: Put, h: HeadBox, flip: boolean): void {
  const neck = h.upright ? h.bottom : h.top;
  const dir = h.upright ? 1 : -1; // towards the body
  const y0 = neck - 2;
  const wrapH = 5;
  const half = 13;
  for (let i = 0; i < wrapH; i++) {
    const y = y0 + i * dir;
    const c = i === 1 || i === 3 ? WOOL_STRIPE : WOOL;
    fillRect(put, h.cx - half, y, half * 2 + 1, 1, c);
    put(h.cx - half - 1, y, INK);
    put(h.cx + half + 1, y, INK);
  }
  // the tail hangs down (gravity) past the chin or along the inverted head
  const tx = flip ? h.cx + half - 4 : h.cx - half;
  const tailStart = h.upright ? neck + 3 : neck - 1;
  for (let i = 0; i < 8; i++) {
    const y = tailStart + i;
    const c = i % 4 === 1 ? WOOL_STRIPE : WOOL;
    fillRect(put, tx, y, 4, 1, c);
    put(tx - 1, y, INK);
    put(tx + 4, y, INK);
  }
  fillRect(put, tx, tailStart + 8, 4, 1, INK);
}

const RED: RGB = [228, 52, 52];
const GREEN: RGB = [86, 204, 96];
const BOLT: RGB = [255, 222, 72];
const SHELL: RGB = [244, 244, 248];

export const BADGE_W = 13;
export const BADGE_H = 7;
/** Gap between the crown and the badge, past the headphone band. */
const BADGE_GAP = 3;

/**
 * A little battery floating just past the crown (above an upright head, below a hanging one). Low: an empty shell
 * with a red sliver that blinks (`on` flips with the frame), the outline turning red. Charging: full green with a bolt.
 */
export function drawBatteryBadge(put: Put, h: HeadBox, kind: "battery_low" | "charging", on: boolean): void {
  const x0 = h.cx - Math.floor(BADGE_W / 2);
  const y0 = h.upright ? h.top - BADGE_GAP - BADGE_H : h.bottom + BADGE_GAP + 1;
  const bodyW = BADGE_W - 2; // the last two columns are the cap
  const rim = kind === "battery_low" && on ? RED : INK;
  for (let y = 0; y < BADGE_H; y++)
    for (let x = 0; x < bodyW; x++) {
      const edge = y === 0 || y === BADGE_H - 1 || x === 0 || x === bodyW - 1;
      put(x0 + x, y0 + y, edge ? rim : SHELL);
    }
  fillRect(put, x0 + bodyW, y0 + 2, 1, BADGE_H - 4, rim);
  fillRect(put, x0 + bodyW + 1, y0 + 2, 1, BADGE_H - 4, rim);
  if (kind === "battery_low") {
    if (on) fillRect(put, x0 + 1, y0 + 1, 2, BADGE_H - 2, RED);
    return;
  }
  fillRect(put, x0 + 1, y0 + 1, bodyW - 2, BADGE_H - 2, GREEN);
  // a zig-zag bolt across the middle
  const bolt: [number, number][] = [[6, 1], [5, 2], [4, 3], [5, 3], [6, 3], [5, 4], [4, 5]];
  for (const [bx, by] of bolt) put(x0 + bx, y0 + by, BOLT);
}
