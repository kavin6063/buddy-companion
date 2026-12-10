// Where things are on a character cut-out: its box, feet, hands and chest. Pure (no DOM).
import type { SheetPixels } from "../analyzeSprite";

export type Pt = readonly [number, number];
/** Pixel box; x1 and y1 are exclusive. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Landmarks {
  box: Box;
  /** Bottom centre of the figure, the ground contact point. */
  feet: Pt;
  /** Hands as seen by the viewer: the far left and far right of the figure around arm height. */
  handL: Pt;
  handR: Pt;
  /** Where a held laptop goes. */
  chest: Pt;
}

/** Alpha at or above this counts as part of the figure. */
export const ALPHA_ON = 128;
/** Rows searched for hands, as fractions of the figure's height from the top. */
const HAND_BAND = [0.25, 0.7] as const;
/** Hand centre sits this far inside the outermost pixel, as a fraction of the figure's width. */
const HAND_INSET = 0.05;

export const alphaAt = (px: SheetPixels, x: number, y: number): number => px.data[(y * px.width + x) * 4 + 3];

export function opaqueBox(px: SheetPixels): Box | null {
  let x0 = px.width,
    y0 = px.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < px.height; y++)
    for (let x = 0; x < px.width; x++)
      if (alphaAt(px, x, y) >= ALPHA_ON) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/** The outermost opaque column on one side within the hand band, and the middle row where it occurs. */
function handOn(px: SheetPixels, box: Box, side: -1 | 1): Pt {
  const h = box.y1 - box.y0;
  const from = Math.floor(box.y0 + h * HAND_BAND[0]);
  const to = Math.ceil(box.y0 + h * HAND_BAND[1]);
  const edges: { x: number; y: number }[] = [];
  for (let y = from; y < to; y++) {
    if (side < 0) {
      for (let x = box.x0; x < box.x1; x++)
        if (alphaAt(px, x, y) >= ALPHA_ON) {
          edges.push({ x, y });
          break;
        }
    } else {
      for (let x = box.x1 - 1; x >= box.x0; x--)
        if (alphaAt(px, x, y) >= ALPHA_ON) {
          edges.push({ x, y });
          break;
        }
    }
  }
  const inset = (box.x1 - box.x0) * HAND_INSET;
  if (!edges.length) return [side < 0 ? box.x0 + inset : box.x1 - inset, box.y0 + h * 0.45];
  const best = side < 0 ? Math.min(...edges.map((e) => e.x)) : Math.max(...edges.map((e) => e.x));
  const rows = edges.filter((e) => Math.abs(e.x - best) <= 2).map((e) => e.y);
  const y = rows[Math.floor(rows.length / 2)];
  return [best + 0.5 - side * inset, y + 0.5];
}

export function findLandmarks(px: SheetPixels): Landmarks {
  const box = opaqueBox(px);
  if (!box) throw new Error("The image has no visible character (it is fully transparent).");
  const cx = (box.x0 + box.x1) / 2;
  const h = box.y1 - box.y0;
  return { box, feet: [cx, box.y1], handL: handOn(px, box, -1), handR: handOn(px, box, 1), chest: [cx, box.y0 + h * 0.35] };
}
