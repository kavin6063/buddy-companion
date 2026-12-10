import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const DIR = path.resolve(__dirname, "../../../../assets/characters/buddy");
const meta = JSON.parse(fs.readFileSync(path.join(DIR, "animations.json"), "utf8"));
const read = (p: string) => PNG.sync.read(fs.readFileSync(p));

describe.each(meta.suits as string[])("sprite sheet: %s", (suit) => {
  const sheet = read(path.join(DIR, suit, "sprites.png"));
  const W = meta.frameWidth;
  const alphaIn = (img: PNG, ox: number, oy: number) => {
    const alphas = new Set<number>();
    let filled = 0;
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const a = img.data[((oy + y) * img.width + ox + x) * 4 + 3];
        alphas.add(a);
        if (a) filled++;
      }
    return { alphas, filled };
  };

  it("has the documented grid size", () => {
    expect(sheet.width).toBe(meta.columns * W);
    expect(sheet.height).toBe(meta.rows * meta.frameHeight);
  });

  it("every listed frame is drawn, unused cells are empty, alpha is binary", () => {
    for (const [name, a] of Object.entries<{ row: number; frames: number }>(meta.animations))
      for (let col = 0; col < meta.columns; col++) {
        const { alphas, filled } = alphaIn(sheet, col * W, a.row * W);
        if (col < a.frames) expect(filled, `${name}[${col}]`).toBeGreaterThan(300);
        else expect(filled, `${name}[${col}] should be empty`).toBe(0);
        for (const v of alphas) expect([0, 255]).toContain(v); // no anti-aliasing
      }
  });

  it("individual frame files match the sheet", () => {
    for (const [name, a] of Object.entries<{ row: number; frames: number }>(meta.animations))
      for (let i = 0; i < a.frames; i++) {
        const f = read(path.join(DIR, suit, "frames", `${name}_${i}.png`));
        expect([f.width, f.height]).toEqual([W, W]);
        for (let y = 0; y < W; y += 7)
          for (let x = 0; x < W; x += 5) {
            const si = ((a.row * W + y) * sheet.width + i * W + x) * 4;
            const fi = (y * W + x) * 4;
            expect(f.data.subarray(fi, fi + 4)).toEqual(sheet.data.subarray(si, si + 4));
          }
      }
  });

  it("the laptop never covers the head: the typing pose's head matches the plain hang's", () => {
    const { rows, hangTop } = meta.head;
    const typing = read(path.join(DIR, suit, "frames", "hang_laptop_3.png")); // bob 0, blink
    const plain = read(path.join(DIR, suit, "frames", "hang_curious_3.png")); // bob 0, blink, nothing beside the head
    const from = (hangTop * W) * 4;
    const to = ((hangTop + rows) * W) * 4;
    expect(Buffer.compare(typing.data.subarray(from, to), plain.data.subarray(from, to))).toBe(0);
  });

  it("standing poses wear the swinging head, turned upright", () => {
    const { rows, hangTop, standTop } = meta.head;
    const hang = read(path.join(DIR, suit, "frames", "hang_0.png"));
    const lastHangRow = hangTop + rows - 1;
    // rows below the hanging body art hold only the head; at bob 0 these frames have nothing else beside it
    const firstHeadOnlyRow = hangTop + 5;
    for (const name of ["idle_0", "idle_1", "walk_0", "walk_2", "walk_3", "walk_5", "swing_0", "swing_2"]) {
      const stand = read(path.join(DIR, suit, "frames", `${name}.png`));
      for (let y = firstHeadOnlyRow; y <= lastHangRow; y++) {
        const sy = standTop + (lastHangRow - y);
        for (let x = 0; x < W; x++) {
          const hi = (y * W + x) * 4;
          const si = (sy * W + x) * 4;
          if (!hang.data[hi + 3]) continue; // outside the head: the swing frames' raised arm may sit beside it
          expect(stand.data.subarray(si, si + 4), `${name} (${x},${sy})`).toEqual(hang.data.subarray(hi, hi + 4));
        }
      }
    }
  });
});
