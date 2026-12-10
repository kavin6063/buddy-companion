// The buddy's mood: which expression it shows right now. Pure (clock injected) so it is testable without timers.
import type { BuddyEvent } from "@shared/types/recipe";

export type Mood = "neutral" | "happy" | "curious" | "alert" | "thinking" | "sleepy" | "talk" | "sad" | "working";

/**
 * Higher wins. Do Not Disturb sleep beats everything (PRD §2.5), events beat chat, chat beats ambient states, ambient
 * beats a running focus session or the app in front.
 */
export const PRIORITY = { focus: 1, ambient: 2, chat: 3, event: 4, dnd: 5 } as const;

/** Each source owns one slot, so a new push from the same source replaces the old one. */
export type MoodSource = "event" | "say" | "chat" | "idle" | "focus" | "app" | "dnd";

export interface MoodPush {
  mood: Mood;
  ms: number;
  priority: number;
  source: MoodSource;
}

/** Overlay-local signals that aren't on the automation bus. */
export type MoodSignal =
  | "chat.thinking" | "chat.reply" | "chat.success" | "chat.error" | "chat.done"
  | "user.idle" | "user.back" | "app.work" | "app.other" | "dnd.on" | "dnd.off" | "power.plugged";

export interface MoodChange {
  push?: MoodPush;
  /** Sources whose mood should end now (e.g. coming back ends "sleepy"). */
  clear?: MoodSource[];
}

const SEC = 1000;
const FOREVER = 24 * 3600 * SEC;

const ev = (mood: Mood, ms: number): MoodChange => ({ push: { mood, ms, priority: PRIORITY.event, source: "event" } });

/** Maps a bus event or overlay signal to a mood change. Unknown types return null. */
export function moodFor(type: BuddyEvent["type"] | MoodSignal, payload: Record<string, unknown> = {}): MoodChange | null {
  switch (type) {
    case "task.completed":
      return ev("happy", 3 * SEC);
    case "habit.logged":
      return ev("happy", 2.5 * SEC);
    case "git.pushed":
      return ev("happy", 4 * SEC);
    case "power.plugged": // the charger was connected: the happy face shows once the charging battery is lowered
      return ev("happy", 6 * SEC);
    case "habit.streak_broken":
      return ev("sad", 4 * SEC);
    case "task.overdue":
      return ev("alert", 4 * SEC);
    case "focus.started": {
      const minutes = Number(payload.minutes);
      const ms = Number.isFinite(minutes) && minutes > 0 ? minutes * 60 * SEC : 25 * 60 * SEC;
      return { push: { mood: "thinking", ms, priority: PRIORITY.focus, source: "focus" } };
    }
    case "focus.ended":
      return { ...ev("happy", 3 * SEC), clear: ["focus"] };
    case "chat.thinking":
      return { push: { mood: "thinking", ms: 60 * SEC, priority: PRIORITY.chat, source: "chat" } };
    case "chat.reply":
      return { push: { mood: "talk", ms: 2.5 * SEC, priority: PRIORITY.chat, source: "chat" } };
    case "chat.success":
      return { push: { mood: "happy", ms: 2.5 * SEC, priority: PRIORITY.chat, source: "chat" } };
    case "chat.error":
      return { push: { mood: "curious", ms: 2.5 * SEC, priority: PRIORITY.chat, source: "chat" } };
    case "chat.done":
      return { clear: ["chat"] };
    case "user.idle":
      return { push: { mood: "sleepy", ms: FOREVER, priority: PRIORITY.ambient, source: "idle" } };
    case "user.back":
      return { push: { mood: "curious", ms: 2.5 * SEC, priority: PRIORITY.ambient, source: "idle" } };
    case "app.work": // a coding app is in front: typing on the laptop until something more important comes up
      return { push: { mood: "working", ms: FOREVER, priority: PRIORITY.focus, source: "app" } };
    case "app.other":
      return { clear: ["app"] };
    case "dnd.on": // asleep until DND ends, over every other mood
      return { push: { mood: "sleepy", ms: FOREVER, priority: PRIORITY.dnd, source: "dnd" } };
    case "dnd.off":
      return { clear: ["dnd"] };
    default:
      return null;
  }
}

/** Mood for a backend `say` (reminders, recipes, proactivity) based on its hint. */
export function moodForSay(hint: string | undefined): MoodChange {
  const mood: Mood = hint === "alert" ? "alert" : hint === "curious" ? "curious" : hint === "talk" ? "talk" : "happy";
  return { push: { mood, ms: 4 * SEC, priority: PRIORITY.event, source: "say" } };
}

interface Slot extends MoodPush {
  at: number;
  until: number;
}

/**
 * Holds one active mood per source with an expiry and picks the winner: highest priority, then most recent.
 * Re-pushing the same mood from the same source within `cooldownMs` only extends it, so a burst of
 * events (a recipe storm, rapid habit check-ins) doesn't restart the animation over and over.
 */
export class MoodController {
  private slots = new Map<MoodSource, Slot>();

  constructor(
    private now: () => number = Date.now,
    private cooldownMs = 1500,
  ) {}

  apply(change: MoodChange | null) {
    if (!change) return;
    for (const s of change.clear ?? []) this.slots.delete(s);
    if (change.push) this.push(change.push);
  }

  push(p: MoodPush) {
    const t = this.now();
    const prev = this.slots.get(p.source);
    if (prev && prev.mood === p.mood && prev.until > t && t - prev.at < this.cooldownMs) {
      prev.until = Math.max(prev.until, t + p.ms);
      return;
    }
    this.slots.set(p.source, { ...p, at: t, until: t + p.ms });
  }

  clear(source: MoodSource) {
    this.slots.delete(source);
  }

  current(): Mood {
    const t = this.now();
    let best: Slot | null = null;
    for (const [k, s] of this.slots) {
      if (s.until <= t) {
        this.slots.delete(k);
        continue;
      }
      if (!best || s.priority > best.priority || (s.priority === best.priority && s.at >= best.at)) best = s;
    }
    return best?.mood ?? "neutral";
  }
}
