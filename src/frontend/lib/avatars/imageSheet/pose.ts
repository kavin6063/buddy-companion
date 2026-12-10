// Affine pose for one frame: scale about an anchor, optionally turn upside down, rotate, and move the anchor to a target.
import type { Pt } from "./landmarks";

/** Canvas `setTransform(a, b, c, d, e, f)` order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export interface PoseInput {
  /** Source px that lands on `target`. */
  anchor: Pt;
  /** Canvas px. */
  target: Pt;
  /** Source px → canvas px at scale 1. */
  base: number;
  /** Clockwise degrees about the anchor. */
  deg?: number;
  sx?: number;
  sy?: number;
  /** Turned 180° (hanging). */
  upside?: boolean;
  scale?: number;
}
export interface Pose {
  apply(p: Pt): Pt;
  matrix: Matrix;
}

export function makePose({ anchor, target, base, deg = 0, sx = 1, sy = 1, upside = false, scale = 1 }: PoseInput): Pose {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r),
    sin = Math.sin(r);
  const flip = upside ? -1 : 1;
  const kx = base * sx * scale * flip;
  const ky = base * sy * scale * flip;
  // rotation · diag(kx, ky)
  const m00 = cos * kx,
    m01 = -sin * ky,
    m10 = sin * kx,
    m11 = cos * ky;
  const [ax, ay] = anchor;
  const [tx, ty] = target;
  return {
    apply: ([x, y]) => [tx + m00 * (x - ax) + m01 * (y - ay), ty + m10 * (x - ax) + m11 * (y - ay)],
    matrix: [m00, m10, m01, m11, tx - m00 * ax - m01 * ay, ty - m10 * ax - m11 * ay],
  };
}
