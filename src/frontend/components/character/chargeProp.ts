// The "charging" placard held up after a plug-in: a full green battery with a bolt, on a stick like the low-battery sign.
import type { HeldSprite } from "./bottleProp";

type RGB = readonly [number, number, number];

const COLORS: Record<string, RGB> = {
  o: [18, 19, 22], // outline
  b: [250, 236, 196], // board
  g: [86, 204, 96], // charge
  y: [255, 222, 72], // bolt
  s: [140, 92, 52], // stick
};

/** 20 × 24: a full battery with a bolt across it, on a stick the hand grips. */
const GRID = [
  "oooooooooooooooooooo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbbbbbbbbbbbbbo",
  "obooooooooooooobbbbo",
  "obogggggggyggggobbbo",
  "obogggggggyygggooobo",
  "obogggggyyyggggooobo",
  "obogggggyyygggggoobo",
  "obogggggggyyggggoobo",
  "obogggggggyggggooobo",
  "obogggggggggggggobbo",
  "obooooooooooooooobbo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbbbbbbbbbbbbbo",
  "oooooooooooooooooooo",
  "........ooss........",
  "........ooss........",
  "........ooss........",
  "........ooss........",
  "........ooss........",
  "........ooss........",
  "........ooss........",
  "........oooo........",
];

const W = GRID[0].length;
const H = GRID.length;

/** The placard at the user's size (grows gently, like the sign). */
export function chargeSprite(scale = 1): HeldSprite {
  const data = new Uint8ClampedArray(W * H * 4);
  GRID.forEach((row, y) =>
    [...row].forEach((k, x) => {
      const c = COLORS[k];
      if (c) data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }),
  );
  return { w: W, h: H, data, grip: { x: 9.5, y: 19 }, scale };
}
