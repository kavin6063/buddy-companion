import type { Mood } from "@lib/mood/mood";
import type { AnimName } from "./SpriteAnimations";

/** Expression while hanging from the web (the buddy's usual state). null = plain hang. */
export const HANG_MOOD: Record<Mood, AnimName | null> = {
  neutral: null,
  happy: "hang_happy",
  curious: "hang_curious",
  alert: "hang_alert",
  thinking: "hang_think",
  sleepy: "hang_sleep",
  talk: "hang_talk",
  sad: "hang_sad",
  working: "hang_laptop",
};
