// The silk thread the buddy hangs from: straight at rest, bowing into a curve while it swings (the middle lags
// behind the motion, like a real rope), and wiggling in an S-wave when it snaps back in play mode. Pure (no DOM) so it can be tested; PixelBuddy draws it as an SVG path.

/** An S-wave of amplitude 1 peaks at this fraction of its control-point offset. */
const S_PEAK = 0.2887; // 3·t(1−t)(1−2t) at t = (3 − √3)/6

/**
 * A smooth curve from the anchor (0, 0) to the buddy's pivot (0, len). `bow` bulges it sideways by exactly that
 * many px half-way down (the whole web trailing the swing); `wave` adds an S-shaped wiggle of that amplitude
 * (used in play mode as the silk snaps back). Both 0 is a straight line.
 */
export function ropePath(len: number, bow: number, wave = 0): string {
  if (len < 1) return "";
  const r = (n: number) => Math.round(n * 10) / 10;
  const b = (4 / 3) * bow; // a cubic with both controls at 4/3·bow peaks at exactly `bow`
  const w = wave / S_PEAK;
  return `M0 0C${r(b + w)} ${r(len / 3)} ${r(b - w)} ${r((2 * len) / 3)} 0 ${r(len)}`;
}

/** Sideways offset of the rope at depth y (y is linear along the curve). */
export function ropeAt(y: number, len: number, bow: number, wave = 0): number {
  if (len <= 0) return 0;
  const t = Math.min(1, Math.max(0, y / len));
  const b = (4 / 3) * bow,
    w = wave / S_PEAK;
  return 3 * (1 - t) * (1 - t) * t * (b + w) + 3 * (1 - t) * t * t * (b - w);
}

/**
 * How far the thread should bow: proportional to how fast the buddy swings (`omega`, rad/s, at the end of a rope
 * `len` px long) or is dragged (`dragVx`, px/s), so the middle trails behind. Capped so it never looks rubbery.
 */
export function bowTarget(omega: number, len: number, dragVx: number, scale: number): number {
  const raw = omega * len * 0.12 - dragVx * 0.012;
  const cap = Math.min(len * 0.15, 12 * scale);
  return Math.max(-cap, Math.min(cap, raw));
}

/**
 * The path to write to the thread's SVG this frame, or null when it is already showing. `prev` is null on a loop's
 * first frame: the DOM may still hold the previous loop's thread (e.g. after a resize restarted the loop), so the
 * first frame always writes.
 */
export function threadUpdate(prev: string | null, next: string): string | null {
  return prev === next ? null : next;
}

/** Silk width: the same 2px as the original straight thread (plus the 1px dark edge each side), at every buddy size. */
export const threadWidth = () => 2;
