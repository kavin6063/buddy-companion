// Generates the spider-hero buddy sprite sheets (two suits), individual frames,
// animation metadata and the app logo.  Usage: node scripts/gen-sprites.mjs [--preview <dir>]
//
// The character is drawn procedurally from parts (head, lenses, torso, capsule
// limbs) on a palette-indexed grid, so every frame shares exact proportions and
// colours and the output has no anti-aliasing.
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(root, "assets/characters/buddy");
const ICON_DIR = path.join(root, "assets/icons");
const S = 64; // frame size
const COLS = 6;

// ---------- palettes (index char -> rgb) ----------
const BASE = {
  k: [17, 17, 20], // outline / ink
  W: [244, 244, 248], // lens white
  E: [190, 194, 214], // lens shade
  g: [118, 124, 150], // laptop lid
  G: [78, 82, 104], // laptop edge
  l: [170, 225, 255], // laptop logo glow
  z: [244, 244, 248], // glyphs
  y: [255, 210, 80], // sparkle
  x: [236, 238, 246], // web string
  // hanging pose (HANG_ART), sampled from the reference sprite
  o: [26, 28, 25], // outline
  i: [217, 218, 222], // lens
};
export const PALETTES = {
  classic: {
    ...BASE,
    r: [215, 38, 61], // suit
    R: [158, 27, 44], // suit shade
    H: [255, 104, 120], // suit highlight
    w: [110, 14, 30], // web lines
    b: [34, 81, 196], // side panels / arm bands
    B: [22, 56, 138],
    p: [34, 81, 196], // pants
    P: [22, 56, 138],
    e: [17, 17, 20], // chest emblem
    L: [17, 17, 20], // lens rim
    s: [215, 38, 61], // hanging suit (red)
    a: [34, 81, 196], // hanging accents (blue)
  },
  noir: {
    ...BASE,
    r: [44, 44, 54],
    R: [28, 28, 35],
    H: [74, 74, 88],
    w: [16, 16, 20],
    b: [200, 30, 42],
    B: [130, 20, 28],
    p: [36, 36, 45],
    P: [24, 24, 30],
    e: [224, 38, 47],
    L: [224, 38, 47],
    s: [50, 45, 49], // hanging suit, exactly as the reference
    a: [212, 45, 31], // hanging accents
  },
};

// ---------- grid helpers ----------
const blank = () => Array.from({ length: S }, () => Array(S).fill("."));
const inb = (x, y) => x >= 0 && y >= 0 && x < S && y < S;
function maskOf(fn) {
  const m = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (fn(x + 0.5, y + 0.5)) m.push([x, y]);
  return m;
}
function setOf(m) {
  return new Set(m.map(([x, y]) => y * S + x));
}
/** Paints a part: boundary pixels → outline, interior → fill(x,y). */
function paint(g, m, fill, outline = "k") {
  const s = setOf(m);
  for (const [x, y] of m) {
    const edge = !s.has(y * S + x - 1) || !s.has(y * S + x + 1) || !s.has((y - 1) * S + x) || !s.has((y + 1) * S + x);
    g[y][x] = edge && outline ? outline : fill(x, y);
  }
}
function dilate(m, r) {
  const s = setOf(m);
  const out = new Set(s);
  for (const [x, y] of m)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (Math.abs(dx) + Math.abs(dy) <= r + 0.5 && inb(x + dx, y + dy)) out.add((y + dy) * S + x + dx);
  return [...out].map((i) => [i % S, Math.floor(i / S)]);
}
function capsule(ax, ay, bx, by, r) {
  const vx = bx - ax,
    vy = by - ay,
    L2 = vx * vx + vy * vy || 1;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2));
    return Math.hypot(x - (ax + vx * t), y - (ay + vy * t)) <= r;
  };
}
const tAlong = (ax, ay, bx, by) => (x, y) => {
  const vx = bx - ax,
    vy = by - ay,
    L2 = vx * vx + vy * vy || 1;
  return Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2));
};
// ---------- glyphs (drawn white with ink outline) ----------
const GLYPHS = {
  "?": [".###.", "##.##", "...##", "..##.", ".##..", ".....", ".##.."],
  "!": ["##", "##", "##", "##", "..", "##"],
  z: ["####", "..##", ".##.", "####"],
  Z: ["#####", "...##", "..##.", ".##..", "#####"],
  dot: ["##", "##"],
  "*": ["..#..", ".###.", "#####", ".###.", "..#.."],
};
function glyph(g, ch, gx, gy, color = "z") {
  const rows = GLYPHS[ch];
  const m = [];
  rows.forEach((row, j) => [...row].forEach((c, i) => c === "#" && inb(gx + i, gy + j) && m.push([gx + i, gy + j])));
  for (const [x, y] of dilate(m, 1)) if (g[y][x] === ".") g[y][x] = "k";
  for (const [x, y] of m) g[y][x] = color;
}

// ---------- hanging pose: hand-made pixel art ----------
/**
 * Upside down on the web: legs together around the thread (top), elbows tucked, spider emblem, neck.
 * Digitized cell by cell from the reference sprite; drawn at 2x. o outline, s suit, a accent, i lens, x web.
 * The head is drawn separately at 1px (spiderHead) so it can be a little bigger and carry thin web lines.
 */
const HANG_ART = [
  "........oxo........",
  ".......oaxao.......",
  "......osaxaso......",
  ".....ossaxasso.....",
  "...oosssaxasssoo...",
  "..ossssooxoosssso..",
  ".ossssossxssosssso.",
  "ossssoooxxxooosssso",
  "osssosssoxosssossso",
  ".ooossssosossssooo.",
  "...osssosasossso...",
  "..osssosaaasossso..",
  "..ossosasasasosso..",
  "...osssssassssso...",
  "....oossooossoo....",
  "......oosssoo......",
];
const HANG_SCALE = 2;
/** Left edge of the art so its web column (art x 9) lands on frame x 31–32, the swing pivot (meta.webX). */
const HANG_X = 31 - 9 * HANG_SCALE;
/**
 * The left eye at 1px: the reference's L-shaped lens about 1.9x bigger (a rim, i lens), drawn as a base shape
 * that is enlarged EYE_SCALE times. Column 0 is the outer side; the right eye is mirrored.
 * Base lens rows 2–9 are what expressions dim.
 */
const EYE_BASE = [
  "....aaaaaa..",
  "...aaaaaaaa.",
  "..aaiiiiiiaa",
  ".aaiiiiiiiaa",
  "aaiiiiiiiiaa",
  "aaiiiiiiiiaa",
  "aaiiiiiaaaa.",
  "aaiiiiaa....",
  "aaiiiaa.....",
  "aaiiaa......",
  "aaaaa.......",
  "aaaa........",
  "aaa.........",
  "aa..........",
];
const EYE_SCALE = 1.25;
const EYE_W = Math.ceil(EYE_BASE[0].length * EYE_SCALE);
const EYE_H = Math.ceil(EYE_BASE.length * EYE_SCALE);
/** Base-shape rim pixels that open up into lens for the "wide" look. */
const EYE_WIDE = new Set(["7,6", "8,6", "6,7", "5,8", "4,9"]);
/** Head (frame px): centre x, top / bottom y. */
const HEAD = { cx: 32, top: 27, bottom: 61 };
/**
 * Half-width along the head (0 = neck, 1 = crown), the reference's row widths scaled ~1.55x: narrow neck,
 * straight sides through the eyes, then a flat-ish crown.
 */
const HEAD_PROFILE = [
  [0, 10.7],
  [0.08, 13.8],
  [0.16, 16.9],
  [0.24, 20],
  [0.76, 20],
  [0.85, 16.9],
  [0.93, 13.8],
  [1, 8.4],
];
const headHalfWidth = (t) => {
  for (let k = 1; k < HEAD_PROFILE.length; k++) {
    const [t1, w1] = HEAD_PROFILE[k];
    if (t <= t1) {
      const [t0, w0] = HEAD_PROFILE[k - 1];
      return w0 + ((w1 - w0) * (t - t0)) / (t1 - t0);
    }
  }
  return 0;
};
const EYE_TOP = 33;
/** Last row the head covers when hanging at bob 0 (pixel centres up to HEAD.bottom). */
const HEAD_LAST = HEAD.bottom - 1;
/** Head height in rows (34): the same in every pose. */
const HEAD_ROWS = HEAD_LAST - HEAD.top + 1;

/**
 * The spider head, shared by every pose: the reference head shape a little bigger, 2px outline, Spidey web lines,
 * the big eyes. It is designed upside down (neck at the top, as in the hanging pose); standing poses draw it
 * upright, which is the same head turned 180° (it is symmetric about cx, so a vertical flip).
 *  top      first frame row the head covers (the neck when hanging, the crown when upright)
 *  cx       centre column
 *  upright  false = hanging (neck up), true = standing (crown up)
 *  style    lens: normal | wide | blink | closed | sleepy | happy | squint
 */
function spiderHead(g, { top, cx = HEAD.cx, upright = false, style = "normal" }) {
  const h = blank();
  const inHead = (x, y) => {
    const t = (y - HEAD.top) / (HEAD.bottom - HEAD.top);
    return t >= 0 && t <= 1 && Math.abs(x - cx) <= headHalfWidth(t);
  };
  const mask = maskOf(inHead);
  const ms = setOf(mask);
  const edge = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => !ms.has((y + dy) * S + x + dx));

  // web: 8 spokes from between the eyes and two rings around it
  const [wx, wy] = [cx, EYE_TOP + 9];
  const isWeb = (x, y) => {
    const px = x + 0.5 - wx,
      py = y + 0.5 - wy;
    const d = Math.hypot(px, py);
    if (d < 2) return false;
    const a = Math.atan2(py, px);
    const step = Math.PI / 4;
    const delta = a - (Math.round((a - step / 2) / step) * step + step / 2);
    if (Math.abs(d * Math.sin(delta)) < 0.5) return true;
    const ring = d * Math.cos(delta); // straight segments between spokes, like a real web
    return Math.abs(ring - 11.5) < 0.5 || Math.abs(ring - 20) < 0.5;
  };
  for (const [x, y] of mask) h[y][x] = edge(x, y) ? "o" : isWeb(x, y) ? "w" : "s";

  // eyes on top of the web: the base shape enlarged by EYE_SCALE (nearest neighbour keeps it crisp)
  for (let ey = 0; ey < EYE_H; ey++)
    for (let ex = 0; ex < EYE_W; ex++) {
      const sx = Math.min(EYE_BASE[0].length - 1, Math.floor(ex / EYE_SCALE));
      const sy = Math.min(EYE_BASE.length - 1, Math.floor(ey / EYE_SCALE));
      let px = EYE_BASE[sy][sx];
      if (style === "wide" && EYE_WIDE.has(`${sx},${sy}`)) px = "i";
      if (px === "i") {
        const keep =
          style === "normal" || style === "wide"
            ? true
            : style === "happy"
              ? sy <= 4
              : style === "blink" || style === "squint"
                ? sy === 4
                : style === "sleepy"
                  ? sy === 3
                  : false; // closed
        px = keep ? "i" : "s";
      }
      if (px === ".") continue;
      const y = EYE_TOP + ey;
      for (const x of [cx - (EYE_W + 2) + ex, cx + (EYE_W + 1) - ex]) if (inb(x, y)) h[y][x] = px;
    }

  // place it: rows HEAD.top..HEAD_LAST land at top.., flipped when upright
  for (let y = HEAD.top; y <= HEAD_LAST; y++)
    for (let x = 0; x < S; x++) {
      if (h[y][x] === ".") continue;
      const ty = upright ? top + (HEAD_LAST - y) : top + (y - HEAD.top);
      if (inb(x, ty)) g[ty][x] = h[y][x];
    }
}

/** Hanging laptop: lid (seen from behind, like the standing `work` pose) across the chest, just above the head. */
const HANG_LAPTOP = { x0: 18, x1: 45, y0: 11, y1: 25 };
function hangLaptop(g, bob, typing) {
  const { x0, x1, y0, y1 } = HANG_LAPTOP;
  const lid = maskOf((x, y) => x >= x0 && x <= x1 && y >= y0 + bob && y <= y1 + bob);
  paint(g, lid, (x, y) => (y <= y0 + bob + 1 ? "G" : Math.hypot(x + 0.5 - 32, y + 0.5 - (y0 + bob + 7)) < 1.8 ? "l" : "g"), "o");
  // hands gripping the lower corners; typing lifts one a pixel, then the other
  for (const [side, cx] of [[-1, x0 + 1], [1, x1 - 1]]) {
    const lift = typing === side ? 1 : 0;
    const cy = y1 + bob - 1 - lift;
    const hand = maskOf((x, y) => Math.hypot(x - (cx + 0.5), y - (cy + 0.5)) <= 2.6);
    paint(g, hand, () => "s", "o");
  }
}

/**
 * A hanging frame. The pose is fixed (the art + spiderHead); expressions come from the eyes, a 1px bob and glyphs.
 *  bob          0 | 1, the body drops a pixel (the web stays attached)
 *  lens         normal | wide | blink | closed | sleepy | happy | squint
 *  laptop       hold an open laptop (lid seen from behind) across the chest; `typing` lifts one hand or the other
  *  glyphsAfter  [{ ch, x, y, color }] drawn beside the head
 */
function hangFrame(o = {}) {
  const g = blank();
  const bob = o.bob ?? 0;
  const put = (x, y, c) => inb(x, y) && (g[y][x] = c);
  HANG_ART.forEach((row, ay) =>
    [...row].forEach((c, ax) => {
      if (c === ".") return;
      for (let j = 0; j < HANG_SCALE; j++) for (let i = 0; i < HANG_SCALE; i++) put(HANG_X + ax * HANG_SCALE + i, bob + ay * HANG_SCALE + j, c);
    }),
  );
  // keep the thread attached when the body bobs down
  for (let y = 0; y < bob; y++) for (let i = 0; i < HANG_SCALE; i++) put(31 + i, y, "x");

  if (o.laptop) hangLaptop(g, bob, o.typing ?? 0);
  spiderHead(g, { top: HEAD.top + bob, style: o.lens ?? "normal" });

  // marks on the right sit beside the head, which is wider than before
  for (const s of o.glyphsAfter ?? []) glyph(g, s.ch, s.x > 32 ? Math.min(s.x + 5, 61 - GLYPHS[s.ch][0].length) : s.x, s.y, s.color);
  // where the head is on this frame (the app draws accessories from it)
  g.head = { cx: HEAD.cx, top: HEAD.top + bob, bottom: HEAD_LAST + bob, upright: false };
  return g;
}

// ---------- the rig ----------
/**
 * Standing layout (frame rows at bob 0): the upright head from headTop (crown) down HEAD_ROWS rows; the torso
 * starts 2 rows above the head's last row (hidden behind the neck) and is `torso` rows tall. A compact body
 * makes room for the big head and still lets happy/jump rise 6px without cutting the crown off.
 */
const STAND = { headTop: 6, torso: 10 };
const STAND_NECK = STAND.headTop + HEAD_ROWS - 2;

// ---------- water scenes ----------
// The big water bottle, the long arm holding it and the droplets are drawn by the app next to the sprite
// (src/frontend/components/character/bottleProp.ts). The frames just leave the right arm out; this is where
// the app attaches it (frame px), written to animations.json as `waterProp`.
const WATER_SHOULDERS = {
  hang_bottle: [50, 16],
  drink: [50, 16],
  walk_bottle: [40, STAND_NECK + 3],
  show_bottle: [40, STAND_NECK + 2],
};
/**
 * opts:
 *  bob        vertical body offset (+ down)
 *  tilt       head x offset (curious/think)
 *  lens       normal | wide | blink | closed | happy | squint | sleepy
 *  armL/armR  hand target [x, y] (absolute, before bob) ; armLFront/armRFront draw in front of head
 *  legL/legR  foot point [x, y]
 *  sit        legs dangle from a seat line
 *  laptop     typing pose prop
 *  glyphs     [{ch, x, y, color}]
 *  web        [x, y] — draw a web string from this hand to the top edge
 *  (hanging frames are drawn by hangFrame, not this rig)
 */
function frame(o = {}) {
  const g = blank();
  const bob = o.bob ?? 0;
  const sitDrop = o.sit ? 4 : 0;
  const headTop = STAND.headTop + bob + sitDrop;
  const neckY = STAND_NECK + bob + sitDrop;
  const torsoBottom = neckY + STAND.torso;
  const cx = 32;

  // legs
  const hipY = torsoBottom - 2;
  const legs = [
    [cx - 4.5, hipY, ...(o.legL ?? (o.sit ? [cx - 6, hipY + 10] : [cx - 5, 57 + Math.min(0, bob)]))],
    [cx + 4.5, hipY, ...(o.legR ?? (o.sit ? [cx + 6, hipY + 10] : [cx + 5, 57 + Math.min(0, bob)]))],
  ];
  for (const [ax, ay, bx, by] of legs) {
    const t = tAlong(ax, ay, bx, by);
    const side = bx < cx ? -1 : 1;
    const leg = maskOf(capsule(ax, ay, bx, by, 3.2));
    const foot = maskOf(capsule(bx, by + 0.5, bx + side * 2.5, by + 1.2, 2.6));
    paint(g, [...leg, ...foot], (x, y) => {
      if (foot.some(([fx, fy]) => fx === Math.floor(x) && fy === Math.floor(y)) || t(x + 0.5, y + 0.5) > 0.62) return x > bx ? "R" : "r";
      if (t(x + 0.5, y + 0.5) > 0.5) return "B";
      return x > ax ? "P" : "p";
    });
  }

  // torso
  const torso = maskOf((x, y) => {
    const dy = y - neckY;
    if (dy < 0 || dy > STAND.torso) return false;
    const half = 8.5 - Math.max(0, dy - (STAND.torso - 3)) * 0.6;
    return Math.abs(x - cx) <= half;
  });
  paint(g, torso, (x, y) => {
    const dx = x - cx,
      dy = y - neckY;
    if (dy >= STAND.torso - 2) return dx > 2 ? "P" : "p"; // belt / hips
    if (Math.abs(dx) >= 5.5) return dx > 0 ? "B" : "b"; // side panels
    // web-orb emblem
    const ex = x - cx + 0.5,
      ey = y - (neckY + 5);
    const er = Math.hypot(ex, ey);
    if (er <= 2.6 && (er >= 1.8 || Math.abs(ex) < 0.6 || Math.abs(ey) < 0.6)) return "e";
    if (dx > 2 && dy > STAND.torso - 7) return "R";
    return "r";
  });

  // arms
  const shoulderY = neckY + 3;
  const arm = (side, target, front) => ({ side, sx: cx + side * 8, sy: shoulderY, tx: target[0], ty: target[1] + bob + sitDrop, front });
  const arms = [
    arm(-1, o.armL ?? [cx - 11, 50], o.armLFront),
    arm(1, o.armR ?? [cx + 11, 50], o.armRFront),
  ];
  const drawArm = (a) => {
    const t = tAlong(a.sx, a.sy, a.tx, a.ty);
    const m = maskOf(capsule(a.sx, a.sy, a.tx, a.ty, 2.6));
    const hand = maskOf((x, y) => Math.hypot(x - a.tx, y - a.ty) <= 3);
    paint(g, [...m, ...hand], (x, y) => {
      const tt = t(x + 0.5, y + 0.5);
      if (Math.hypot(x + 0.5 - a.tx, y + 0.5 - a.ty) <= 2.2) return "r";
      if (tt > 0.42 && tt < 0.6) return a.side > 0 ? "B" : "b";
      return a.side > 0 ? "R" : "r";
    });
  };
  // the water scenes leave the right arm to the app, which draws it reaching out with the big bottle
  const shown = o.propArm ? arms.slice(0, 1) : arms;
  shown.filter((a) => !a.front).forEach(drawArm);

  // laptop lid (seen from behind) covers the torso
  if (o.laptop) {
    const lid = maskOf((x, y) => x >= 19 && x < 45 && y >= 46 + sitDrop && y < 58 + sitDrop);
    paint(g, lid, (x, y) => (y >= 56 + sitDrop ? "G" : Math.hypot(x - 32, y - (51 + sitDrop)) < 1.8 ? "l" : "g"));
  }

  // head: the hanging pose's head turned upright
  spiderHead(g, { top: headTop, cx: cx + (o.tilt ?? 0), upright: true, style: o.lens ?? "normal" });

  shown.filter((a) => a.front).forEach(drawArm);

  // web string from a hand up to the top
  if (o.web) {
    const [wx, wy] = o.web;
    for (let y = 0; y <= wy + bob; y++) {
      const x = Math.round(wx + (y - (wy + bob)) * (o.webSlope ?? 0));
      if (inb(x, y) && g[y][x] === ".") g[y][x] = "x";
    }
  }

  for (const s of o.glyphs ?? []) glyph(g, s.ch, s.x, s.y + (s.fixed ? 0 : bob), s.color);

  for (const s of o.glyphsAfter ?? []) glyph(g, s.ch, s.x, s.y, s.color);
  g.head = { cx: cx + (o.tilt ?? 0), top: headTop, bottom: headTop + HEAD_ROWS - 1, upright: true };
  return g;
}

// ---------- poses ----------
/** Swinging: the raised hand holding the web (the rope's end) and the free hand that shoots the next web. */
const SWING_PIVOT = [56, 4];
const SWING_HAND = [6, 12];
const UP_L = [6, 29],
  UP_R = [58, 29];

const ANIMS = {
  idle: {
    fps: 4,
    loop: true,
    frames: [
      frame({}),
      frame({}),
      frame({ bob: 1, armL: [21, 51], armR: [43, 51] }),
      frame({ bob: 1, armL: [21, 51], armR: [43, 51] }),
      frame({}),
      frame({ lens: "blink" }),
    ],
  },
  happy: {
    fps: 9,
    loop: true,
    frames: [
      frame({ bob: 2, lens: "happy", legL: [26, 58], legR: [38, 58] }),
      frame({ bob: -3, lens: "happy", armL: UP_L, armR: UP_R }),
      frame({ bob: -6, lens: "happy", armL: [5, 25], armR: [59, 25], glyphs: [{ ch: "*", x: 3, y: 6, color: "y", fixed: true }] }),
      frame({ bob: -5, lens: "happy", armL: UP_L, armR: UP_R, glyphs: [{ ch: "*", x: 56, y: 10, color: "y", fixed: true }] }),
      frame({ bob: -2, lens: "happy" }),
      frame({ bob: 1, lens: "happy", legL: [26, 58], legR: [38, 58] }),
    ],
  },
  thinking: {
    fps: 3,
    loop: true,
    frames: [0, 1, 2, 3].map((i) =>
      frame({
        tilt: 1,
        lens: "squint",
       
        armR: [38, 41],
        armRFront: true,
        glyphs: [
          ...(i >= 1 ? [{ ch: "dot", x: 50, y: 6, fixed: true }] : []),
          ...(i >= 2 ? [{ ch: "dot", x: 55, y: 3, fixed: true }] : []),
          ...(i >= 3 ? [{ ch: "dot", x: 60, y: 0, fixed: true }] : []),
        ],
      }),
    ),
  },
  sleep: {
    fps: 2,
    loop: true,
    frames: [
      frame({ bob: 2, lens: "closed", armL: [22, 52], armR: [42, 52], glyphs: [{ ch: "z", x: 50, y: 8, fixed: true }] }),
      frame({ bob: 2, lens: "closed", armL: [22, 52], armR: [42, 52], glyphs: [{ ch: "z", x: 51, y: 6, fixed: true }] }),
      frame({ bob: 3, lens: "closed", armL: [22, 53], armR: [42, 53], glyphs: [{ ch: "Z", x: 53, y: 2, fixed: true }] }),
      frame({ bob: 3, lens: "closed", armL: [22, 53], armR: [42, 53], glyphs: [{ ch: "Z", x: 54, y: 0, fixed: true }, { ch: "z", x: 48, y: 9, fixed: true }] }),
    ],
  },
  alert: {
    fps: 6,
    loop: true,
    frames: [
      frame({ lens: "wide", armR: [56, 28], armRFront: true, glyphs: [{ ch: "!", x: 57, y: 2, fixed: true, color: "z" }] }),
      frame({ bob: -2, lens: "wide", armR: [58, 31], armRFront: true, glyphs: [{ ch: "!", x: 57, y: 0, fixed: true }] }),
      frame({ lens: "wide", armR: [56, 28], armRFront: true, glyphs: [{ ch: "!", x: 57, y: 2, fixed: true }] }),
      frame({ bob: -2, lens: "wide", armR: [54, 26], armRFront: true, glyphs: [{ ch: "!", x: 57, y: 0, fixed: true }] }),
    ],
  },
  walk: {
    fps: 10,
    loop: true,
    frames: [
      frame({ legL: [25, 56], legR: [39, 58], armL: [22, 48], armR: [43, 52] }),
      frame({ bob: -1, legL: [26, 54], legR: [38, 58], armL: [21, 49], armR: [43, 51] }),
      frame({ legL: [27, 58], legR: [37, 58] }),
      frame({ legL: [25, 58], legR: [39, 56], armL: [21, 52], armR: [42, 48] }),
      frame({ bob: -1, legL: [26, 58], legR: [38, 54], armL: [21, 51], armR: [43, 49] }),
      frame({ legL: [27, 58], legR: [37, 58] }),
    ],
  },
  walk_bottle: {
    fps: 10,
    loop: true,
    frames: [
      frame({ legL: [25, 56], legR: [39, 58], armL: [22, 48], propArm: true }),
      frame({ bob: -1, legL: [26, 54], legR: [38, 58], armL: [21, 49], propArm: true }),
      frame({ legL: [27, 58], legR: [37, 58], propArm: true }),
      frame({ legL: [25, 58], legR: [39, 56], armL: [21, 52], propArm: true }),
      frame({ bob: -1, legL: [26, 58], legR: [38, 54], armL: [21, 51], propArm: true }),
      frame({ legL: [27, 58], legR: [37, 58], propArm: true }),
    ],
  },
  show_bottle: {
    fps: 5,
    loop: true,
    frames: [0, -1, -2, -1].map((bob, i) =>
      frame({
        bob,
        lens: "happy",
        propArm: true,
        glyphsAfter: i === 2 ? [{ ch: "*", x: 6, y: 4, color: "y" }] : [],
      }),
    ),
  },
  sit: {
    fps: 2,
    loop: true,
    frames: [
      frame({ sit: true, armL: [20, 51], armR: [44, 51], legL: [25, 59], legR: [39, 59] }),
      frame({ sit: true, armL: [20, 51], armR: [44, 51], legL: [24, 58], legR: [40, 59] }),
      frame({ sit: true, armL: [20, 51], armR: [44, 51], legL: [25, 59], legR: [39, 59], lens: "blink" }),
      frame({ sit: true, armL: [20, 51], armR: [44, 51], legL: [26, 59], legR: [38, 58] }),
    ],
  },
  hang: {
    fps: 3,
    loop: true,
    // very subtle: a 1px breath and one blink
    frames: [0, 0, 1, 1, 0, 0].map((bob, i) => hangFrame({ bob, lens: i === 5 ? "blink" : "normal" })),
  },
  hang_bottle: {
    fps: 4,
    loop: true,
    frames: [0, 1, 0, 1].map((bob) => hangFrame({ bob, lens: "happy" })),
  },
  drink: {
    fps: 4,
    loop: true,
    frames: [0, 1, 2, 3].map((i) =>
      hangFrame({
        bob: i % 2,
        lens: i < 2 ? "closed" : "happy",
        glyphsAfter: i >= 2 ? [{ ch: "*", x: 4, y: i === 2 ? 30 : 18, color: "y" }] : [],
      }),
    ),
  },
  curious: {
    fps: 3,
    loop: true,
    frames: [
      frame({ tilt: -1, glyphs: [{ ch: "?", x: 54, y: 2, fixed: true }] }),
      frame({ tilt: -2, glyphs: [{ ch: "?", x: 54, y: 0, fixed: true }] }),
      frame({ tilt: 1, glyphs: [{ ch: "?", x: 54, y: 1, fixed: true }] }),
      frame({ tilt: 0, lens: "blink" }),
    ],
  },
  work: {
    fps: 8,
    loop: true,
    frames: [
      frame({ laptop: true, lens: "squint", armL: [22, 54], armR: [42, 53], armLFront: true, armRFront: true }),
      frame({ laptop: true, lens: "squint", armL: [22, 53], armR: [42, 54], armLFront: true, armRFront: true }),
      frame({ laptop: true, lens: "squint", armL: [22, 54], armR: [42, 53], armLFront: true, armRFront: true }),
      frame({ laptop: true, lens: "blink", armL: [22, 53], armR: [42, 54], armLFront: true, armRFront: true }),
    ],
  },
  talk: {
    fps: 6,
    loop: true,
    frames: [
      frame({ lens: "wide", armR: [49, 44], armRFront: true }),
      frame({ bob: 1, armR: [45, 46], armRFront: true }),
      frame({ lens: "happy", armR: [50, 42], armRFront: true }),
      frame({ bob: 1, armR: [45, 46], armRFront: true }),
    ],
  },
  jump: {
    fps: 6,
    loop: false,
    frames: [
      frame({ bob: 3, legL: [25, 58], legR: [39, 58], armL: [22, 52], armR: [42, 52] }),
      frame({ bob: -6, lens: "wide", armR: [58, 9], web: [58, 9], legL: [28, 53], legR: [36, 55] }),
    ],
  },
  drag: {
    fps: 4,
    loop: true,
    frames: [
      frame({ lens: "wide", armL: UP_L, armR: UP_R, legL: [28, 59], legR: [36, 59] }),
      frame({ lens: "wide", armL: [7, 27], armR: [57, 27], legL: [27, 58], legR: [37, 59] }),
    ],
  },

  // ---- hanging expressions (mood engine). Appended last so older row indices never move. ----
  // Same pose as `hang` (hangFrame); expressions come from the lenses, a bob and glyphs beside the head.
  hang_happy: {
    fps: 8,
    loop: true,
    frames: [0, 1, 2, 1].map((i) =>
      hangFrame({
        bob: i === 2 ? 1 : 0,
        lens: "happy",
        glyphsAfter: i === 1 ? [{ ch: "*", x: 4, y: 34, color: "y" }] : i === 2 ? [{ ch: "*", x: 55, y: 30, color: "y" }] : [],
      }),
    ),
  },
  hang_curious: {
    fps: 3,
    loop: true,
    frames: [
      hangFrame({ lens: "wide", glyphsAfter: [{ ch: "?", x: 54, y: 36 }] }),
      hangFrame({ bob: 1, lens: "wide", glyphsAfter: [{ ch: "?", x: 54, y: 34 }] }),
      hangFrame({ glyphsAfter: [{ ch: "?", x: 54, y: 35 }] }),
      hangFrame({ lens: "blink" }),
    ],
  },
  hang_alert: {
    fps: 6,
    loop: true,
    frames: [0, 1, 0, 1].map((i) => hangFrame({ bob: i, lens: "wide", glyphsAfter: [{ ch: "!", x: 56, y: 34 + i, color: "z" }] })),
  },
  hang_think: {
    fps: 3,
    loop: true,
    frames: [0, 1, 2, 3].map((i) =>
      hangFrame({
        lens: "squint",
        glyphsAfter: [
          ...(i >= 1 ? [{ ch: "dot", x: 52, y: 44 }] : []),
          ...(i >= 2 ? [{ ch: "dot", x: 56, y: 40 }] : []),
          ...(i >= 3 ? [{ ch: "dot", x: 60, y: 36 }] : []),
        ],
      }),
    ),
  },
  hang_sleep: {
    // closed eyes + a slow breath; the floating Z's are drawn by the overlay (SleepZ.tsx)
    fps: 2,
    loop: true,
    frames: [
      hangFrame({ lens: "closed" }),
      hangFrame({ lens: "closed" }),
      hangFrame({ bob: 1, lens: "closed" }),
      hangFrame({ bob: 1, lens: "closed" }),
    ],
  },
  hang_talk: {
    fps: 6,
    loop: true,
    frames: [hangFrame({ lens: "wide" }), hangFrame({ bob: 1 }), hangFrame({ lens: "happy" }), hangFrame({ bob: 1 })],
  },
  hang_sad: {
    fps: 2,
    loop: true,
    frames: [0, 0, 1, 1].map((bob, i) => hangFrame({ bob, lens: i === 3 ? "closed" : "sleepy" })),
  },

  // ---- screen-wide swinging. Drawn travelling LEFT: the right hand holds the web (the rope ends at SWING_PIVOT),
  // the left hand hangs forward, the legs trail behind. Both arms pass behind the head so it stays pixel-identical
  // to every other pose. The app mirrors the frame for rightward travel. ----
  swing: {
    fps: 4,
    loop: true,
    frames: [0, 1, 0, -1].map((sway, i) =>
      frame({
        lens: i === 3 ? "blink" : "normal",
        armR: SWING_PIVOT,
        armL: [14, 54],
        legL: [34 + sway, 58],
        legR: [42 + sway, 56],
      }),
    ),
  },
  swing_shoot: {
    fps: 8,
    loop: true,
    frames: [0, 1].map((i) =>
      frame({
        lens: "wide",
        armR: SWING_PIVOT,
        armL: SWING_HAND,
        legL: [34 + i, 58],
        legR: [42 - i, 56],
      }),
    ),
  },

  // ---- working: a coding app is in front, so the buddy hangs there typing on a laptop ----
  hang_laptop: {
    fps: 8,
    loop: true,
    frames: [-1, 1, -1, 1].map((typing, i) => hangFrame({ laptop: true, typing, bob: i === 2 ? 1 : 0, lens: i === 3 ? "blink" : "squint" })),
  },
};

// ---------- output ----------
function writePng(file, w, h, painter) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  painter((x, y, rgb) => {
    const i = (y * w + x) * 4;
    png.data[i] = rgb[0];
    png.data[i + 1] = rgb[1];
    png.data[i + 2] = rgb[2];
    png.data[i + 3] = rgb[3] ?? 255;
  });
  fs.writeFileSync(file, PNG.sync.write(png));
}
const blit = (put, g, pal, ox, oy, scale = 1) => {
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const c = pal[g[y][x]];
      if (!c) continue;
      for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) put(ox + x * scale + i, oy + y * scale + j, c);
    }
};

const names = Object.keys(ANIMS);
const lowestRow = (g) => {
  for (let y = S - 1; y >= 0; y--) if (g[y].some((c) => c !== ".")) return y;
  return S - 1;
};
const meta = {
  frameWidth: S,
  frameHeight: S,
  columns: COLS,
  rows: names.length,
  suits: Object.keys(PALETTES),
  /** Sprite row (exclusive) where the feet touch the floor. */
  groundY: lowestRow(ANIMS.idle.frames[0]) + 1,
  /** Sprite row that rests on a window's top edge while sitting. */
  seatY: STAND_NECK + 4 + STAND.torso,
  /** The one head design: HEAD rows tall, from `hangTop` (neck) in hang frames, upright from `standTop` (crown) at bob 0. */
  head: { rows: HEAD_ROWS, hangTop: HEAD.top, standTop: STAND.headTop },
  /** The eyes inside the head: first eye row counted from the neck end, rows tall, and half the span across both. */
  eyes: { offset: EYE_TOP - HEAD.top, rows: EYE_H, half: EYE_W + 2 },
  /** Where the web rope ends on screen-wide swing frames (frame px; other poses pivot at webX + 1, 0). */
  pivots: { swing: SWING_PIVOT, swing_shoot: SWING_PIVOT },
  /** The free hand the next web shoots from. */
  hands: { swing_shoot: SWING_HAND },
  /** Web string exits the top of hang frames at this row. */
  hangTopY: 0,
  /** Column (left edge of the 2px web) where the web attaches in hang frames; pivot = webX + 1. */
  webX: 31,
  /** Water scenes: where the app attaches the long arm holding the big bottle (frame px). */
  waterProp: Object.fromEntries(Object.entries(WATER_SHOULDERS).map(([k, shoulder]) => [k, { shoulder }])),
  /** Arm colours for that prop per built-in suit: hanging pose (s/o) and standing rig (r/b/k). */
  propColors: Object.fromEntries(
    Object.entries(PALETTES).map(([suit, p]) => [suit, { hang: { fill: p.s, outline: p.o }, stand: { fill: p.r, band: p.b, outline: p.k } }]),
  ),
  animations: {},
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(ICON_DIR, { recursive: true });
for (const [suit, pal] of Object.entries(PALETTES)) {
  const dir = path.join(OUT_DIR, suit);
  fs.rmSync(path.join(dir, "frames"), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "frames"), { recursive: true });
  writePng(path.join(dir, "sprites.png"), COLS * S, names.length * S, (put) => {
    names.forEach((name, row) => {
      const a = ANIMS[name];
      meta.animations[name] = { row, frames: a.frames.length, fps: a.fps, loop: a.loop, head: a.frames.map((g) => g.head) };
      a.frames.forEach((g, col) => blit(put, g, pal, col * S, row * S));
    });
  });
  for (const name of names)
    ANIMS[name].frames.forEach((g, i) => writePng(path.join(dir, "frames", `${name}_${i}.png`), S, S, (put) => blit(put, g, pal, 0, 0)));
}
fs.writeFileSync(path.join(OUT_DIR, "animations.json"), JSON.stringify(meta, null, 2) + "\n");
fs.rmSync(path.join(OUT_DIR, "sprites.png"), { force: true }); // legacy single sheet

// 1024px logo: classic happy frame on a navy tile with a faint web
const LOGO = 1024,
  scale = 14,
  off = (LOGO - S * scale) / 2;
const hero = ANIMS.happy.frames[2];
writePng(path.join(ICON_DIR, "buddy-logo.png"), LOGO, LOGO, (put) => {
  const r = 200;
  for (let y = 0; y < LOGO; y++)
    for (let x = 0; x < LOGO; x++) {
      const dx = Math.max(r - x, x - (LOGO - 1 - r), 0);
      const dy = Math.max(r - y, y - (LOGO - 1 - r), 0);
      if (dx * dx + dy * dy > r * r) continue;
      const px = x - LOGO / 2,
        py = y - LOGO / 2;
      const a = Math.atan2(py, px),
        d = Math.hypot(px, py);
      const spoke = Math.PI / 6;
      const delta = a - Math.round(a / spoke) * spoke;
      const web = Math.abs(d * Math.sin(delta)) < 3 || Math.abs((d * Math.cos(delta)) % 110) < 3;
      const t = y / LOGO;
      put(x, y, web ? [44, 50, 92] : [Math.round(16 + 10 * t), Math.round(18 + 8 * t), Math.round(38 + 22 * t)]);
    }
  blit(put, hero, PALETTES.classic, off, off + 30, scale);
});

// optional enlarged preview for QA
const pi = process.argv.indexOf("--preview");
if (pi > 0) {
  const pdir = process.argv[pi + 1];
  fs.mkdirSync(pdir, { recursive: true });
  for (const [suit, pal] of Object.entries(PALETTES)) {
    const sc = 3;
    writePng(path.join(pdir, `preview-${suit}.png`), COLS * S * sc, names.length * S * sc, (put) => {
      for (let y = 0; y < names.length * S * sc; y++)
        for (let x = 0; x < COLS * S * sc; x++) {
          const checker = (Math.floor(x / 12) + Math.floor(y / 12)) % 2 ? [205, 205, 215] : [230, 230, 238];
          put(x, y, (Math.floor(y / (S * sc)) + Math.floor(x / (S * sc))) % 2 ? checker.map((v) => v - 12) : checker);
        }
      names.forEach((name, row) => ANIMS[name].frames.forEach((g, col) => blit(put, g, pal, col * S * sc, row * S * sc, sc)));
    });
  }
}
console.log(`wrote ${names.length} animations × ${Object.keys(PALETTES).length} suits (${COLS}x${names.length} grid of ${S}px) + frames + logo`);
