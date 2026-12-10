// The floor line at the bottom of the screen, where the walk-in scene walks and the buddy naps in a corner:
// clear of an auto-hidden Dock. Pure math plus the live window's metrics.

export const GROUND = {
  /** The floor's usual safe zone above the window's bottom edge (px). */
  gap: 8,
  /** With an auto-hidden bottom Dock: stand clear of where it slides up (px). */
  dockClearance: 56,
};

/** Where the overlay window (the screen's work area) sits on its screen, in points. */
export interface ScreenMetrics {
  screenW: number;
  screenH: number;
  /** The work area's top-left on the screen (originY = the menu bar's height). */
  originX: number;
  originY: number;
  innerW: number;
  innerH: number;
}

/** Below this, a gap between the work area and the screen edge isn't a shown Dock. */
const DOCK_SPACE = 20;

/**
 * How high the floor sits above the window's bottom edge. The overlay is the screen's work area, so a Dock that is
 * always shown (bottom or side) already has its own space outside it: a small gap is enough. When no Dock space is
 * reserved anywhere, the Dock auto-hides (macOS reserves nothing, or a ~4 pt strip on older versions) and would slide
 * up right over a character standing at the edge — so stand clear of it.
 */
export function floorLift({ screenW, screenH, originY, innerW, innerH }: ScreenMetrics): number {
  const bottomGap = screenH - (originY + innerH);
  const sideGap = screenW - innerW;
  if (bottomGap >= DOCK_SPACE || sideGap >= DOCK_SPACE) return GROUND.gap;
  return GROUND.dockClearance;
}

/** The work area's origin from the Rust shell (get_overlay_origin); null until it has loaded. */
let shellOrigin: readonly [number, number] | null = null;
export const setShellOrigin = (o: readonly [number, number]): void => {
  shellOrigin = o;
};

/** The live window's metrics (read every frame, so moving to another display follows). */
export const screenMetrics = (): ScreenMetrics => ({
  screenW: window.screen.width,
  screenH: window.screen.height,
  originX: shellOrigin?.[0] ?? window.screenX,
  originY: shellOrigin?.[1] ?? window.screenY,
  innerW: window.innerWidth,
  innerH: window.innerHeight,
});
