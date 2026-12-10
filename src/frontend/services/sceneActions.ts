// What each kind of reminder scene offers and what its answers do. Overlay.tsx renders these; nothing here is
// specific to one task type, so a new reminder kind is one more entry in each table.
import type { SayPayload } from "@lib/reminders";
import { I, type LucideIcon } from "../components/ui";
import { actions, SNOOZE_MIN } from "./api";

export type SceneKind = NonNullable<SayPayload["kind"]>;
/** done = did it / stop; snooze = remind again; pause = stop a repeating one; dismiss = just close; timeout = ignored. */
export type SceneResult = "done" | "snooze" | "pause" | "dismiss" | "timeout";

export interface SceneButton {
  label: string;
  icon?: LucideIcon;
  result: SceneResult;
}

export const SCENE_BUTTONS: Record<SceneKind, SceneButton[]> = {
  interval: [
    { label: "Done", icon: I.check, result: "done" },
    { label: "Remind me again", result: "snooze" },
    { label: "Pause", result: "pause" },
  ],
  reminder: [
    { label: "Done", icon: I.check, result: "done" },
    { label: "Snooze 15m", result: "snooze" },
    { label: "Dismiss", result: "dismiss" },
  ],
  alarm: [
    { label: "Stop", icon: I.stop, result: "done" },
    { label: "Snooze 5m", result: "snooze" },
  ],
};

/** How long a scene waits for an answer. An alarm beeps until just before its next ring (every 2 min). */
export const SCENE_TIMEOUT_MS: Record<SceneKind, number> = { interval: 10 * 60_000, reminder: 10 * 60_000, alarm: 110_000 };

/** Sends a scene's answer to the occurrence it belongs to; the backend's lifecycle decides what it means per kind. */
export function sceneEffect(result: SceneResult, occurrenceId: number): () => Promise<unknown> {
  return () => actions.resolveOccurrence(occurrenceId, { type: result });
}

/** Another scene is already showing: ask again shortly (an alarm rings again by itself). */
export function sceneRetry(kind: SceneKind, occurrenceId: number): (() => Promise<unknown>) | null {
  if (kind === "alarm") return null;
  return () => actions.resolveOccurrence(occurrenceId, { type: "snooze", minutes: SNOOZE_MIN.retry });
}
