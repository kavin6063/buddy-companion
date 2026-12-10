import type { Rect } from "../components/character/PixelBuddy";
import type { LucideIcon } from "../components/ui";
import type { SceneKind } from "../services/sceneActions";

export const CHAT_W = 360;
export const CHAT_H = 440;
export const SPEECH_W = 260;

export interface SpeechAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  /** Closing without acting ("Not now"): counts as a dismissal for the nudge back-off. */
  dismiss?: boolean;
  /** A mood chip: the pixel face for this score instead of text (the label stays for VoiceOver). */
  face?: number;
}

export interface Speech {
  text: string;
  /** Smaller second line (briefing extras that didn't fit). */
  detail?: string;
  actions?: SpeechAction[];
  until: number;
  /** A buddy scene: expiry counts as "remind me again" (alarms just go quiet until their next ring). */
  scene?: { occurrenceId: number; kind: SceneKind; preview: boolean; emoji: string; detail?: string };
  /** The gatekeeper nudge this bubble shows (absent for reactive speech). */
  nudge?: { id: string; priority: number };
}

export type SayText = (text: string, actions?: SpeechAction[], ms?: number) => void;

/** Puts a bubble above the buddy, or below it when there's no room (the buddy usually hangs near the top). */
export function placeNear(r: Rect, w: number, h: number): { style: React.CSSProperties; below: boolean } {
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.x + r.w / 2 - w / 2));
  let top = r.y - h - 18;
  let below = false;
  if (top < 8) {
    top = Math.min(window.innerHeight - h - 8, r.y + r.h + 18);
    below = true;
  }
  return { style: { left, top, width: w }, below };
}
