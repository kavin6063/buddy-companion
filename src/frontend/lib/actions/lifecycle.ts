// How one occurrence moves when it fires or the user answers it. Pure: the occurrences model applies the result.
// Tasks, reminders and alarms share the states but not the rules (a dismissed task still needs doing).
import type { ActionStatus, ActionType, Occurrence, OccurrenceState, Schedule } from "@shared/types/action";

/** Undismissed alarms ring again every `repeatMin` minutes, at most `maxRings` times. */
export const ALARM = { repeatMin: 2, maxRings: 5 };

/** How the buddy presents an occurrence; also picks the scene's buttons (services/sceneActions.ts). */
export type AlertKind = "reminder" | "alarm" | "interval";

export const alertKind = (type: ActionType, schedule: Pick<Schedule, "kind"> | null): AlertKind =>
  type === "alarm" ? "alarm" : schedule?.kind === "interval" ? "interval" : "reminder";

/** Default "remind me again" minutes, and the short retry when another scene is already up. */
export const SNOOZE_MIN: Record<AlertKind, number> & { retry: number } = { reminder: 15, alarm: 5, interval: 10, retry: 2 };

/** States that still need something: an alert, an answer, or (for tasks) doing it. */
export const OPEN_STATES: readonly OccurrenceState[] = ["pending", "firing", "ringing", "snoozed"];
export const isOpen = (o: Pick<Occurrence, "state">, type: ActionType): boolean =>
  OPEN_STATES.includes(o.state) || (type === "task" && o.state === "dismissed");

/** What happened: a fire from the scheduler, an answer from a scene/bubble/list, or the scheduler giving up. */
export type OccEvent =
  | { type: "fire" }
  | { type: "done" }
  | { type: "snooze"; minutes?: number }
  | { type: "dismiss" }
  | { type: "pause" }
  /** The scene was showing and nobody answered. */
  | { type: "timeout" }
  /** Fired long ago and never answered at all (the overlay was closed, the nudge was dropped). */
  | { type: "expire" }
  /** Found too late to be useful (missed-event policy). */
  | { type: "missed" }
  /** Dropped quietly (missed-event policy "skip"). */
  | { type: "skip" };

export interface OccContext {
  type: ActionType;
  schedule: Schedule | null;
}

export interface Transition {
  state: OccurrenceState;
  /** New fire_at; undefined = unchanged. */
  fireAt?: string | null;
  rings?: number;
  /** Set fired_at to now. */
  fired?: boolean;
  /** Set resolved_at to now (the occurrence is finished). */
  resolved?: boolean;
  /** Change the action's own status (a one-off finishing, a series pausing). */
  action?: ActionStatus;
}

const later = (now: Date, min: number): string => new Date(now.getTime() + min * 60_000).toISOString();

/** A finished one-off action is done; a series keeps going (the scheduler creates the next occurrence). */
function finish(ctx: OccContext, state: OccurrenceState): Transition {
  const oneOff = ctx.schedule?.kind !== "repeat" && ctx.schedule?.kind !== "interval";
  return { state, resolved: true, fireAt: null, ...(oneOff ? { action: "done" as const } : {}) };
}

/** The occurrence after `ev`, or null when the event changes nothing (or doesn't apply in this state). */
export function transition(ctx: OccContext, occ: Pick<Occurrence, "state" | "rings">, ev: OccEvent, now: Date): Transition | null {
  const kind = alertKind(ctx.type, ctx.schedule);
  const open = isOpen(occ, ctx.type);
  if (!open && ev.type !== "done") return null;
  if (occ.state === "done") return null;
  switch (ev.type) {
    case "fire": {
      if (kind !== "alarm") return { state: "firing", fired: true, fireAt: null };
      const rings = occ.rings + 1;
      // the last ring waits for an answer like any other alert; nobody answering then means it was missed
      return rings < ALARM.maxRings
        ? { state: "ringing", rings, fired: true, fireAt: later(now, ALARM.repeatMin) }
        : { state: "firing", rings, fired: true, fireAt: null };
    }
    case "done": {
      const t = finish(ctx, "done");
      // ticking off a task always finishes the task itself, even a one-off without a schedule
      return ctx.type === "task" && !ctx.schedule ? { ...t, action: "done" } : t;
    }
    case "snooze":
      return { state: "snoozed", fireAt: later(now, ev.minutes ?? ctx.schedule?.snooze_min ?? SNOOZE_MIN[kind]), rings: 0 };
    case "dismiss":
      // a dismissed task is still to do (and can go overdue); a dismissed reminder or alarm is over
      return ctx.type === "task" ? { state: "dismissed", fireAt: null } : finish(ctx, "dismissed");
    case "pause":
      return { state: "skipped", resolved: true, fireAt: null, action: "paused" };
    case "timeout":
      // an ignored alarm keeps ringing by itself; anything else asks again later
      if (kind === "alarm") return null;
      return { state: "snoozed", fireAt: later(now, ctx.schedule?.snooze_min ?? SNOOZE_MIN[kind]), rings: 0 };
    case "expire":
      if (kind === "interval") return finish(ctx, "skipped");
      if (kind === "alarm") return finish(ctx, "missed");
      return ctx.type === "task" ? { state: "dismissed", fireAt: null } : finish(ctx, "dismissed");
    case "missed":
      return ctx.type === "task" ? { state: "dismissed", fireAt: null } : finish(ctx, "missed");
    case "skip":
      return finish(ctx, "skipped");
  }
}
