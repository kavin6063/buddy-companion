// Crisp pixel art at any size: every canvas that draws the character keeps a backing store in device pixels (not CSS px).
// Pure, so it is tested.

/** The on-screen scale: the size setting (buddy_scale), a little smaller while napping. */
export function liveScale(base: number, napping: boolean): number {
  return base * (napping ? 0.85 : 1);
}

/** A canvas backing-store size in device pixels for `cssPx` CSS pixels. */
export function backing(cssPx: number, dpr: number): number {
  return Math.round(cssPx * dpr);
}

/** The display's device-pixel ratio (1 when unknown). */
export const deviceRatio = (): number => (typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
