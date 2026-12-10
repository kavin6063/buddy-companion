import type { SheetPixels } from "@lib/avatars/analyzeSprite";

/** A transparent w×h image with the given filled rectangles ([x0, y0, x1, y1), exclusive ends). */
export function img(w: number, h: number, rects: [number, number, number, number][]): SheetPixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const [x0, y0, x1, y1] of rects)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        data[i] = 40;
        data[i + 1] = 40;
        data[i + 2] = 40;
        data[i + 3] = 255;
      }
  return { width: w, height: h, data };
}

/** A figure on a 400×500 canvas: body 170–230 × 40–460 and arms out to x 60 and 340 at rows 200–220. */
export const figure = () =>
  img(400, 500, [
    [170, 40, 230, 460],
    [60, 200, 340, 220],
  ]);
