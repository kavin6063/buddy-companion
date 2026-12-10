// The weather umbrella: a spider-web canopy (red panels, black ribs and rings, blue scalloped trim) on a long stick
// with a J handle, held like the bottle and the battery sign. Drawn procedurally so it stays crisp at any size.
import type { HeldSprite } from "./bottleProp";

type RGB = readonly [number, number, number];

const INK: RGB = [18, 19, 22];
const RED: RGB = [214, 44, 52];
const RED_DARK: RGB = [158, 26, 38];
const RED_LIGHT: RGB = [250, 120, 116];
const WEB: RGB = [30, 22, 34];
const TRIM: RGB = [44, 98, 214];
const TRIM_LIGHT: RGB = [116, 170, 255];
const SHAFT: RGB = [196, 200, 214];
const SHAFT_DARK: RGB = [118, 122, 140];
const GRIP: RGB = [92, 58, 34];

/** Canopy geometry in sprite px. */
const W = 44;
const CX = 21.5;
const RX = 21;
const RY = 13;
/** Rim row (the canopy's widest line) and the scallops hanging under it. */
const RIM = 15;
const SCALLOP_R = 3;
const SCALLOPS = 7;
const SHAFT_X = 21;
const SHAFT_END = 44;
const H = 51;
/** Radial ribs, as fractions of the half-width at the rim (0 = centre). */
const RIBS = [-1, -0.62, -0.24, 0.24, 0.62, 1];

const inDome = (x: number, y: number) => y <= RIM && ((x + 0.5 - CX) / RX) ** 2 + ((y + 0.5 - RIM) / RY) ** 2 <= 1;

/** The scalloped trim under the rim: one half-disc per panel. */
function inScallop(x: number, y: number): boolean {
  if (y < RIM || y > RIM + SCALLOP_R + 1) return false;
  const step = (RX * 2) / SCALLOPS;
  const k = Math.floor((x + 0.5 - (CX - RX)) / step);
  if (k < 0 || k >= SCALLOPS) return false;
  const sx = CX - RX + step * (k + 0.5);
  return Math.hypot(x + 0.5 - sx, y + 0.5 - RIM) <= SCALLOP_R + 0.4;
}

/** Distance (px) from a canopy pixel to the nearest rib line from the tip to the rim. */
function ribDistance(x: number, y: number): number {
  const tip: readonly [number, number] = [CX, RIM - RY];
  let best = Infinity;
  for (const f of RIBS) {
    const ex = CX + f * RX;
    const dx = ex - tip[0];
    const dy = RIM - tip[1];
    const t = Math.max(0, Math.min(1, ((x + 0.5 - tip[0]) * dx + (y + 0.5 - tip[1]) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x + 0.5 - (tip[0] + dx * t), y + 0.5 - (tip[1] + dy * t)));
  }
  return best;
}

/** Normalised elliptical radius from the tip-centred rim ellipse (0 at the rim centre, 1 at the edge). */
const domeRadius = (x: number, y: number) => Math.hypot((x + 0.5 - CX) / RX, (y + 0.5 - RIM) / RY);

function canopyColor(x: number, y: number): RGB | null {
  const dome = inDome(x, y);
  const scallop = inScallop(x, y);
  if (!dome && !scallop) return null;
  // outline: any neighbour outside the shape
  const inside = (a: number, b: number) => inDome(a, b) || inScallop(a, b);
  if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) return INK;
  if (scallop && !dome) return x % 3 === 0 ? TRIM_LIGHT : TRIM;
  const r = domeRadius(x, y);
  // spider web: ribs from the tip and two rings across the panels
  if (ribDistance(x, y) < 0.42 || Math.abs(r - 0.42) < 0.05 || Math.abs(r - 0.74) < 0.04) return WEB;
  // a highlight on the upper left, a shadow towards the rim
  if (x < CX - 3 && y < RIM - 5 && r > 0.48 && r < 0.7) return RED_LIGHT;
  return y >= RIM - 2 ? RED_DARK : RED;
}

function buildGrid(): (RGB | null)[][] {
  const g: (RGB | null)[][] = Array.from({ length: H }, () => Array.from({ length: W }, () => null));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y][x] = canopyColor(x, y);
  // the finial on top
  const tipY = RIM - RY;
  g[tipY - 2][SHAFT_X] = INK;
  g[tipY - 1][SHAFT_X] = SHAFT;
  g[tipY - 2][SHAFT_X + 1] = INK;
  g[tipY - 1][SHAFT_X + 1] = SHAFT_DARK;
  // the shaft: 2 px with an outline, from under the trim to the handle
  for (let y = RIM + 1; y < SHAFT_END; y++) {
    if (g[y][SHAFT_X] && y <= RIM + SCALLOP_R) continue;
    g[y][SHAFT_X - 1] = INK;
    g[y][SHAFT_X] = SHAFT;
    g[y][SHAFT_X + 1] = SHAFT_DARK;
    g[y][SHAFT_X + 2] = INK;
  }
  // the J handle curling to the left
  const hook: [number, number, RGB][] = [
    [SHAFT_END, SHAFT_X, GRIP], [SHAFT_END, SHAFT_X + 1, GRIP], [SHAFT_END + 1, SHAFT_X, GRIP], [SHAFT_END + 1, SHAFT_X + 1, GRIP],
    [SHAFT_END + 2, SHAFT_X, GRIP], [SHAFT_END + 2, SHAFT_X - 1, GRIP], [SHAFT_END + 3, SHAFT_X - 1, GRIP], [SHAFT_END + 3, SHAFT_X - 2, GRIP],
    [SHAFT_END + 3, SHAFT_X - 3, GRIP], [SHAFT_END + 2, SHAFT_X - 4, GRIP], [SHAFT_END + 1, SHAFT_X - 4, GRIP],
  ];
  for (const [y, x, c] of hook) {
    g[y][x] = c;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!g[y + dy]?.[x + dx]) g[y + dy][x + dx] = INK;
  }
  return g;
}

let cached: (RGB | null)[][] | null = null;

/** The umbrella at the user's size; the hand grips the shaft just above the handle. */
export function umbrellaSprite(scale = 1): HeldSprite {
  cached ??= buildGrid();
  const data = new Uint8ClampedArray(W * H * 4);
  cached.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c) data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }),
  );
  return { w: W, h: H, data, grip: { x: SHAFT_X + 1, y: SHAFT_END - 4 }, scale };
}
