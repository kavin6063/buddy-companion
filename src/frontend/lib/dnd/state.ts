// Do Not Disturb state (PRD §4.6), stored as JSON in config `dnd_state`. Pure: parse, validate, expiry.
import { z } from "zod";
import type { DndMode } from "../nudge/types";

export type { DndMode } from "../nudge/types";
export type DndSource = "command" | "tray" | "hotkey" | "schedule" | "menu";
export type DndEndedBy = "expiry" | "manual" | "hotkey" | "tray" | "command" | "menu";

export const DndStateSchema = z.object({
  on: z.literal(true),
  mode: z.enum(["soft", "strict"]),
  startedAt: z.number(),
  until: z.number().nullable(),
  source: z.enum(["command", "tray", "hotkey", "schedule", "menu"]),
});
export type DndState = z.infer<typeof DndStateSchema>;

/** The stored JSON → a state, or null when awake (empty, unreadable or malformed). */
export function readDndState(raw: string): DndState | null {
  if (!raw) return null;
  try {
    const r = DndStateSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Has a timed DND run out at `now`? */
export const isExpired = (s: DndState, now: number): boolean => s.until !== null && s.until <= now;

/** A short "until 15:00" / "for 30 min" description for confirmations. */
export function describeUntil(until: number | null, now: number): string {
  if (until === null) return "";
  const d = new Date(until);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? `until ${time}` : `until ${time} tomorrow`;
}

/** Mode label used in lines and the tray. */
export const modeLabel = (m: DndMode): string => (m === "strict" ? "strict" : "soft");

/** What the backend pushes on every DND change (`dnd` over the socket). */
export interface DndChange {
  state: DndState | null;
  announce: "enter" | "exit" | "already" | null;
  /** The line to say when announcing. */
  line: string;
}
