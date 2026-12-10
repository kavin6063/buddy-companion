// Rule-based quality check for an uploaded sprite sheet. Pure (no DOM), so it runs in tests and the webview alike.
import defaultMeta from "@assets/characters/buddy/animations.json";

export interface SheetPixels {
  width: number;
  height: number;
  /** RGBA, row-major (ImageData.data or a decoded PNG buffer). */
  data: Uint8Array | Uint8ClampedArray;
}

export interface SheetMeta {
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  groundY: number;
  seatY: number;
  hangTopY: number;
  animations: Record<string, { row: number; frames: number }>;
}

export interface SpriteIssue {
  code: string;
  message: string;
  anim?: string;
  frame?: number;
}

export interface FrameStats {
  filled: number;
  /** Bounding box of opaque pixels within the cell, or null when empty. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
}

export interface SpriteReport {
  verdict: "good" | "bad";
  score: number;
  errors: SpriteIssue[];
  warnings: SpriteIssue[];
  frames: Record<string, FrameStats[]>;
}

/** Fewer opaque pixels than this and a frame counts as empty. */
const MIN_FILLED = 20;
const SEMI_ALPHA_RATIO = 0.01;
const HEIGHT_JITTER = 0.25;
const ANCHOR_TOLERANCE = 3;
const MIN_BOX_AREA = 0.1;
/** Animations whose lowest pixel should rest on groundY (others move the body on purpose). */
const GROUNDED = ["idle", "walk", "walk_bottle", "show_bottle", "talk", "work", "thinking", "curious", "alert"];

export const SPRITE_SPEC: SheetMeta = defaultMeta;

export function expectedSize(meta: SheetMeta = SPRITE_SPEC) {
  return { width: meta.columns * meta.frameWidth, height: meta.rows * meta.frameHeight };
}

/** Row count of the oldest sheet layout (before the hanging-expression rows); anything from here up is accepted. */
export const LEGACY_ROWS = 17;

/** The sheet cut down to its first `rows` rows (a sheet made when the layout had one more row: that last row is ignored). */
function firstRows(img: SheetPixels, rows: number, frameHeight: number): SheetPixels {
  const height = rows * frameHeight;
  return { width: img.width, height, data: img.data.subarray(0, img.width * height * 4) };
}

/** The spec cut down to the rows an older sheet actually has. */
function legacyMeta(meta: SheetMeta, rows: number): SheetMeta {
  const animations = Object.fromEntries(Object.entries(meta.animations).filter(([, a]) => a.row < rows));
  return { ...meta, rows, animations };
}

function cellStats(img: SheetPixels, ox: number, oy: number, w: number, h: number) {
  let filled = 0;
  let semi = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = img.data[((oy + y) * img.width + ox + x) * 4 + 3];
      if (!a) continue;
      if (a < 255) semi++;
      filled++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return { filled, semi, box: filled ? { x0, y0, x1, y1 } : null };
}

function sameCell(img: SheetPixels, ax: number, bx: number, oy: number, w: number, h: number) {
  for (let y = 0; y < h; y++) {
    const row = (oy + y) * img.width;
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) if (img.data[(row + ax + x) * 4 + c] !== img.data[(row + bx + x) * 4 + c]) return false;
  }
  return true;
}

export function analyzeSprite(img: SheetPixels, meta: SheetMeta = SPRITE_SPEC): SpriteReport {
  const errors: SpriteIssue[] = [];
  const warnings: SpriteIssue[] = [];
  const frames: Record<string, FrameStats[]> = {};
  const { frameWidth: W, frameHeight: H } = meta;
  let want = expectedSize(meta);
  const rows = img.height / H;
  if (img.width === want.width && rows === meta.rows + 1) img = firstRows(img, meta.rows, H);
  else if (img.width === want.width && Number.isInteger(rows) && rows >= LEGACY_ROWS && rows < meta.rows) {
    meta = legacyMeta(meta, rows);
    want = expectedSize(meta);
    warnings.push({
      code: "legacy-rows",
      message: `This sheet uses an older ${rows}-row layout. It works, but the newer poses (rows ${rows + 1}+) fall back to the plain hang pose. Download the new template to add them.`,
    });
  }
  const done = (): SpriteReport => {
    const score = Math.max(0, Math.min(100, 100 - 40 * errors.length - 6 * warnings.length));
    return { verdict: errors.length ? "bad" : "good", score, errors, warnings, frames };
  };

  if (img.width !== want.width || img.height !== want.height) {
    errors.push({
      code: "size",
      message: `Sheet is ${img.width}×${img.height}px; it must be ${want.width}×${want.height}px (${meta.columns} columns × ${meta.rows} rows of ${W}×${H} frames).`,
    });
    return done();
  }

  let opaque = 0;
  let semi = 0;
  for (let i = 3; i < img.data.length; i += 4) {
    if (img.data[i]) opaque++;
    if (img.data[i] && img.data[i] < 255) semi++;
  }
  if (opaque === img.width * img.height) {
    errors.push({ code: "no-alpha", message: "The sheet has no transparent background; the character would be drawn as solid boxes." });
    return done();
  }
  if (opaque && semi / opaque > SEMI_ALPHA_RATIO)
    warnings.push({
      code: "semi-alpha",
      message: `${Math.round((semi / opaque) * 100)}% of pixels are semi-transparent (anti-aliasing). Pixel art looks best with fully opaque or fully clear pixels.`,
    });

  const used = new Set<string>();
  for (const [name, a] of Object.entries(meta.animations)) {
    const list: FrameStats[] = [];
    const edge: number[] = [];
    const tiny: number[] = [];
    for (let f = 0; f < a.frames; f++) {
      used.add(`${a.row}:${f}`);
      const s = cellStats(img, f * W, a.row * H, W, H);
      list.push({ filled: s.filled, box: s.box });
      const b = s.box;
      // box is null only for a fully empty cell, which is already below MIN_FILLED
      if (!b || s.filled < MIN_FILLED) {
        errors.push({ code: "empty-frame", message: `${name} frame ${f + 1} (row ${a.row + 1}, column ${f + 1}) is empty.`, anim: name, frame: f });
        continue;
      }
      // The top edge is fine (raised arms, effects, the web on hang frames); sides and bottom bleed or get cropped.
      if (b.x0 === 0 || b.x1 === W - 1 || b.y1 === H - 1) edge.push(f);
      if ((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) < MIN_BOX_AREA * W * H) tiny.push(f);
    }
    const nums = (l: number[]) => l.map((f) => f + 1).join(", ");
    if (edge.length)
      warnings.push({ code: "edge", message: `${name}: frame ${nums(edge)} touches the side or bottom of its cell and may be clipped.`, anim: name, frame: edge[0] });
    if (tiny.length)
      warnings.push({ code: "tiny", message: `${name}: frame ${nums(tiny)} is very small; the character may be hard to see.`, anim: name, frame: tiny[0] });
    frames[name] = list;

    const boxes = list.map((s) => s.box).filter((b): b is NonNullable<FrameStats["box"]> => !!b);
    if (boxes.length < 2) continue;
    const heights = boxes.map((b) => b.y1 - b.y0 + 1);
    const max = Math.max(...heights);
    if ((max - Math.min(...heights)) / max > HEIGHT_JITTER)
      warnings.push({ code: "size-jitter", message: `${name}: the character's height changes a lot between frames, so it will appear to grow and shrink.`, anim: name });

    const anchor = name === "sit" ? { y: meta.seatY, bottom: false } : name.startsWith("hang") ? { y: meta.hangTopY, bottom: false } : { y: meta.groundY, bottom: true };
    if (anchor.bottom && GROUNDED.includes(name)) {
      const off = boxes.find((b) => Math.abs(b.y1 + 1 - anchor.y) > ANCHOR_TOLERANCE);
      if (off)
        warnings.push({
          code: "ground",
          message: `${name}: feet should rest on pixel row ${anchor.y} of each frame (found ${off.y1 + 1}); the character will float or sink.`,
          anim: name,
          frame: boxes.indexOf(off),
        });
    } else if (name.startsWith("hang") && boxes.some((b) => b.y0 > meta.hangTopY + ANCHOR_TOLERANCE)) {
      warnings.push({ code: "hang-top", message: `${name}: hanging frames should start at the top of the cell, where the web attaches.`, anim: name });
    }

    if (a.frames > 1 && list.every((s) => s.filled >= MIN_FILLED)) {
      let moving = false;
      for (let f = 1; f < a.frames && !moving; f++) moving = !sameCell(img, 0, f * W, a.row * H, W, H);
      if (!moving) warnings.push({ code: "static", message: `${name}: all frames are identical, so the animation won't move.`, anim: name });
    }
  }

  const stray: string[] = [];
  for (let r = 0; r < meta.rows; r++)
    for (let c = 0; c < meta.columns; c++)
      if (!used.has(`${r}:${c}`) && cellStats(img, c * W, r * H, W, H).filled) stray.push(`row ${r + 1} col ${c + 1}`);
  if (stray.length)
    warnings.push({ code: "unused-cell", message: `Unused cells contain pixels and will be ignored: ${stray.slice(0, 5).join(", ")}${stray.length > 5 ? "…" : ""}.` });

  return done();
}
