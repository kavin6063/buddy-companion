// What the webview draws for a line the backend says (the `SayPayload`), and the objects the buddy can hold.
// Which lines get said, and how a due occurrence is announced, is decided by the Python backend.
import type { AlertStyle } from "@shared/types/action";
import type { Suggestion } from "./suggestion";
import type { Priority } from "./nudge/types";

export interface SayPayload {
  text: string;
  mood?: "happy" | "alert" | "talk" | "curious";
  suggestion?: Suggestion;
  /** The occurrence a reminder bubble or scene answers (Done / Snooze / …). */
  occurrenceId?: number;
  /** Show a "Reply" button that opens the chat. */
  reply?: boolean;
  /**
   * alarm and any task with a scene alert style play a buddy scene (see `scene`); a bare interval shows Done / Snooze / Pause
   * in a bubble.
   */
  kind?: "reminder" | "alarm" | "interval";
  /** True when the buddy should swing/walk in holding `emoji` (an action reminder). */
  scene?: boolean;
  /** For scenes: "swing" | "walk" | "random". */
  alertStyle?: AlertStyle;
  /** What the buddy holds: an emoji or "obj:<name>"; undefined = the avatar default. */
  emoji?: string;
  /** Second line under the title (task description). */
  detail?: string;
  /** Settings "Test reminder": play the scene without touching any task. */
  preview?: boolean;
  /** Unprompted lines go through the NudgeManager with these settings; absent = the user caused it, drawn right away. */
  nudge?: SayNudge;
  /** The scheduler already sent a native notification, so the gatekeeper must not send another. */
  notified?: boolean;
  /** Low-battery warning level: the buddy holds the "plug me in" sign instead of a plain bubble. */
  battery?: number;
  /** The lowest warning level (no worried bounce, it just stays put). */
  batteryCritical?: boolean;
  /** Charged to this % (the "charged to" setting): a soft note, the charging battery waved with a short bubble. */
  charged?: number;
  /** The daily mood check-in: five face chips and "Not now" (overlay/useMood.ts draws it). */
  moodPrompt?: boolean;
  /** Buttons that open a dashboard route ("Details" → "/tasks"). */
  links?: { label: string; route: string }[];
}

/** A say's place in the gatekeeper (see nudge/types.ts `Nudge`). */
export interface SayNudge {
  id: string;
  kind: string;
  priority: Priority;
  expiresAt?: number;
  cooldownMs?: number;
  dailyCap?: number;
}

/** Held values starting with this name a built-in pixel prop instead of an emoji. */
export const PROP_OBJECT_PREFIX = "obj:";
export const PROP_OBJECTS = { bottle: "💧", sign_plug: "🔌", battery_charge: "🔋", umbrella: "☂️" } as const;
export type PropObject = keyof typeof PROP_OBJECTS;

/** The built-in prop a held value names, if any ("obj:bottle" → "bottle"). */
export function propObject(v: string | null | undefined): PropObject | null {
  if (!v?.startsWith(PROP_OBJECT_PREFIX)) return null;
  const name = v.slice(PROP_OBJECT_PREFIX.length);
  return isPropObject(name) ? name : null;
}

const isPropObject = (name: string): name is PropObject => name in PROP_OBJECTS;

/** A printable glyph for a held value (chips, lists, bubbles). */
export function displayEmoji(v: string | null | undefined, fallback = ""): string {
  if (!v) return fallback;
  const obj = propObject(v);
  if (obj) return PROP_OBJECTS[obj];
  return v.startsWith(PROP_OBJECT_PREFIX) ? fallback : v;
}

const GUESSES: [RegExp, string][] = [
  [/\b(water|hydrat\w*|drink\b)/i, "obj:bottle"],
  [/\b(break|coffee|tea|rest)\b/i, "☕"],
  [/\b(stretch\w*|exercise|workout|gym|push-?ups?|walk)\b/i, "💪"],
  [/\b(meds?|medicine|pills?|vitamins?)\b/i, "💊"],
  [/\b(read|reading|study|book)\b/i, "📚"],
  [/\b(meditat\w*|breathe|breathing|yoga)\b/i, "🧘"],
  [/\b(eat|lunch|dinner|breakfast|snack)\b/i, "🍎"],
  [/\b(sleep|bed|nap)\b/i, "😴"],
  [/\b(work|finish|code|email|report|deploy)\b/i, "💻"],
];

/** A sensible held object for a task title, or null to use the avatar default. */
export function guessEmoji(title: string): string | null {
  for (const [re, e] of GUESSES) if (re.test(title)) return e;
  return null;
}
