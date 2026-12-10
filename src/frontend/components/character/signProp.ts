// The low-battery "plug me in" sign: a little placard on a stick, drawn as pixel art like the bottle.
import type { HeldSprite } from "./bottleProp";

type RGB = readonly [number, number, number];

const COLORS: Record<string, RGB> = {
  o: [18, 19, 22], // outline
  b: [250, 236, 196], // board
  r: [214, 48, 49], // battery: low charge
  g: [120, 122, 130], // plug prongs / cable
  s: [140, 92, 52], // stick
};

/** 20 × 24: an empty battery with a red sliver and a plug on the left, on a stick the hand grips. */
const GRID = [
  "oooooooooooooooooooo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbbbbbbbbbbbbbo",
  "obbbbbbooooooooobbbo",
  "obgggbbobbbbbbbooobo",
  "obbbggbobbbbbbbooobo",
  "obbbbggorrbbbbbooobo",
  "obbbbbborrbbbbbbbbbo",
  "obbbbggorrbbbbbooobo",
  "obbbggbobbbbbbbooobo",
  "obgggbbobbbbbbbooobo",
  "obbbbbbooooooooobbbo",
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

/** The sign at the user's size (it's already big, so it grows gently, like the bottle). */
export function signSprite(scale = 1): HeldSprite {
  const data = new Uint8ClampedArray(W * H * 4);
  GRID.forEach((row, y) =>
    [...row].forEach((k, x) => {
      const c = COLORS[k];
      if (c) data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }),
  );
  return { w: W, h: H, data, grip: { x: 9.5, y: 19 }, scale };
}
