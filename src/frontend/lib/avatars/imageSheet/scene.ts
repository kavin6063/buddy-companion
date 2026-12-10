// Turns a frame spec into the pose of the figure and the overlays drawn around it, in supersampled canvas px.
import type { Landmarks, Pt } from "./landmarks";
import type { FrameSpec, Mark } from "./plan";
import { makePose, type Pose } from "./pose";

export const RENDER = {
  /** Output frame size (px). */
  frame: 64,
  /** Supersampling: each frame is drawn at frame·k and shrunk. */
  k: 8,
  /** Figure height and max width in frame px. */
  height: 52,
  maxWidth: 56,
  /** Feet end on this row (exclusive), like the built-in sheets. */
  ground: 61,
  /** Feet row when hanging upside down. */
  hangTop: 6,
  /** Where the rope ends on swing frames, and the free hand that shoots the next web (frame px, from animations.json). */
  swingPivot: [56, 4],
  swingHand: [6, 12],
  /** Web line width in frame px. */
  web: 1.7,
} as const;

export type Overlay =
  | { kind: "line"; from: Pt; to: Pt; width: number }
  | { kind: "mark"; mark: Mark }
  | { kind: "laptop"; center: Pt; upside: boolean; typing: -1 | 0 | 1 };

export interface Scene {
  pose: Pose;
  overlays: Overlay[];
}

/** Source px → canvas px so the figure is RENDER.height tall, narrowed if it would be wider than RENDER.maxWidth. */
export function baseScale(lm: Landmarks): number {
  const { k, height, maxWidth } = RENDER;
  const w = lm.box.x1 - lm.box.x0;
  const h = lm.box.y1 - lm.box.y0;
  return Math.min((height * k) / h, (maxWidth * k) / w);
}

const px = ([x, y]: Pt): Pt => [x * RENDER.k, y * RENDER.k];

export function frameScene(f: FrameSpec, lm: Landmarks): Scene {
  const { k, ground, hangTop, swingPivot, swingHand, web } = RENDER;
  const base = baseScale(lm);
  const bob = f.bob ?? 0;
  const overlays: Overlay[] = [];
  const line = (from: Pt, to: Pt, width: number = web) => overlays.push({ kind: "line", from, to, width: width * k });

  let pose: Pose;
  if (f.kind === "hang") {
    pose = makePose({ anchor: lm.feet, target: px([32, hangTop + bob]), base, deg: f.deg, upside: true, scale: 0.98 });
    const [fx, fy] = pose.apply(lm.feet);
    line([32 * k, 0], [fx, fy + 3 * k]);
  } else if (f.kind === "swing") {
    pose = makePose({ anchor: lm.handR, target: px([50, 13]), base, deg: -38 + (f.sway ?? 0) * 3, scale: 0.86 });
    line(pose.apply(lm.handR), px(swingPivot));
  } else {
    const sy = (f.sy ?? 1) * (1 - Math.max(0, bob) * 0.015);
    pose = makePose({ anchor: lm.feet, target: px([32, ground + Math.min(0, bob)]), base, deg: f.deg, sx: f.sx, sy });
  }

  for (const extra of f.extras ?? []) {
    if (extra === "webUp") {
      const [hx, hy] = pose.apply(lm.handR);
      line([hx, hy], [hx + 3 * k, 0]);
    } else if (extra === "shoot") line(pose.apply(lm.handL), px(swingHand), 1.6);
    else overlays.push({ kind: "laptop", center: pose.apply(lm.chest), upside: f.kind === "hang", typing: f.typing ?? 0 });
  }
  for (const mark of f.marks ?? []) overlays.push({ kind: "mark", mark });
  return { pose, overlays };
}
