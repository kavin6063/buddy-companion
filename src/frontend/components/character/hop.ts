import type { AnimName } from "./SpriteAnimations";
import type { RigMode } from "./useBuddyRig";

/** The happy hop's pose: a cheer on the web. */
export const HOP_ANIM: AnimName = "hang_happy";

/** The scene pose once a hop's time is up: the hop's own pose ends, anything a scene set since is left alone. */
export function hopEnded(current: AnimName | null, mode: RigMode): AnimName | null {
  return current === HOP_ANIM && mode !== "scene" ? null : current;
}
