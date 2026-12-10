// What a source image for the sprite maker must look like, and the check that enforces it. Pure (no DOM).
import type { SheetPixels } from "../analyzeSprite";
import { ALPHA_ON, alphaAt, opaqueBox } from "./landmarks";

export type SourceIssueCode = "no-alpha" | "empty" | "too-small" | "many-parts" | "wide" | "cut-off";
export interface SourceIssue {
  code: SourceIssueCode;
  message: string;
}
export interface SourceCheck {
  ok: boolean;
  errors: SourceIssue[];
  warnings: SourceIssue[];
}

export const SOURCE_LIMITS = {
  /** Figure height in px. */
  minHeight: 300,
  maxBytes: 10 * 1024 * 1024,
  /** Share of the image that must be see-through. */
  minClear: 0.15,
  /** Share of the figure's pixels that must be one connected piece. */
  mainPart: 0.85,
  /** Height / width below this is flagged as not upright. */
  minAspect: 0.8,
  types: ["image/png", "image/webp"],
} as const;

/** How the image should be, shown above the picker. */
export const SOURCE_RULES: readonly string[] = [
  "PNG or WebP with a transparent background (remove the background first).",
  "One character, the whole body from head to feet, standing upright with the feet at the bottom.",
  "Front or three-quarter view with the arms a little away from the body: the hands are found at the far left and right.",
  `At least ${SOURCE_LIMITS.minHeight} px tall (bigger is better), up to ${SOURCE_LIMITS.maxBytes / 1024 / 1024} MB.`,
  "No ground shadow, text, logo or extra objects around the character.",
];

/** Labels 4-connected opaque regions on a grid sampled every `step` px; returns the size of the largest and the total. */
function largestPart(px: SheetPixels, step: number): { largest: number; total: number } {
  const w = Math.ceil(px.width / step);
  const h = Math.ceil(px.height / step);
  const on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) on[y * w + x] = alphaAt(px, x * step, y * step) >= ALPHA_ON ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let largest = 0,
    total = 0;
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    let size = 0,
      top = 0;
    stack[top++] = i;
    seen[i] = 1;
    while (top) {
      const j = stack[--top];
      size++;
      const x = j % w;
      for (const n of [j - w, j + w, x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1])
        if (n >= 0 && n < on.length && on[n] && !seen[n]) {
          seen[n] = 1;
          stack[top++] = n;
        }
    }
    total += size;
    largest = Math.max(largest, size);
  }
  return { largest, total };
}

export function checkSourceImage(px: SheetPixels): SourceCheck {
  const errors: SourceIssue[] = [];
  const warnings: SourceIssue[] = [];
  const done = (): SourceCheck => ({ ok: errors.length === 0, errors, warnings });

  let clear = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] < ALPHA_ON) clear++;
  const corners = [
    [0, 0],
    [px.width - 1, 0],
    [0, px.height - 1],
    [px.width - 1, px.height - 1],
  ].every(([x, y]) => alphaAt(px, x, y) < ALPHA_ON);
  if (clear / (px.width * px.height) < SOURCE_LIMITS.minClear || !corners) {
    errors.push({ code: "no-alpha", message: "The background isn't transparent. Remove it first (any background remover works), then save as PNG or WebP." });
    return done();
  }

  const box = opaqueBox(px);
  if (!box) {
    errors.push({ code: "empty", message: "The image is fully transparent; there's no character in it." });
    return done();
  }
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (h < SOURCE_LIMITS.minHeight)
    errors.push({ code: "too-small", message: `The character is ${h} px tall; use an image where it is at least ${SOURCE_LIMITS.minHeight} px tall.` });

  const step = Math.max(1, Math.ceil(Math.max(px.width, px.height) / 400));
  const { largest, total } = largestPart(px, step);
  if (total && largest / total < SOURCE_LIMITS.mainPart)
    errors.push({ code: "many-parts", message: "The image has several separate pieces. Keep just one character with nothing floating around it." });

  if (h < w * SOURCE_LIMITS.minAspect)
    warnings.push({ code: "wide", message: "The character is wider than it is tall, so it will look small. An upright, full-body pose works best." });
  if (box.y1 >= px.height)
    warnings.push({ code: "cut-off", message: "The character touches the bottom edge. Make sure the feet aren't cut off." });
  return done();
}
