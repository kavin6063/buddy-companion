// The unified action system: an Action says what, its Schedule says when, each Occurrence is one due moment,
// and each Delivery is one way the user was told about it (scene, bubble, notification, overdue event).

/** task = something to finish, reminder = something to remember, alarm = rings until stopped. */
export type ActionType = "task" | "reminder" | "alarm";
export type ActionStatus = "active" | "paused" | "done";
export type AlertStyle = "swing" | "walk" | "random" | "bubble";
export type ActionPriority = 1 | 2 | 3;
/** What happens to an occurrence found late (the app was closed or asleep): see backend/actions/missed.ts. */
export type MissedPolicy = "skip" | "notify_once" | "fire_if_recent";
export type RepeatFreq = "daily" | "weekly" | "monthly" | "yearly";
/** Two-letter weekday codes, Monday first. */
export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";

export interface Action {
  id: number;
  type: ActionType;
  title: string;
  notes: string;
  /** Comma-separated. */
  tags: string;
  priority: ActionPriority;
  /** What the buddy holds: an emoji or "obj:<name>"; null = the avatar default. */
  emoji: string | null;
  /** swing/walk/random = the buddy visits (a scene); bubble/null = a plain bubble + notification. */
  alert_style: AlertStyle | null;
  status: ActionStatus;
  created_at: string;
  completed_at: string | null;
  updated_at: string | null;
}

interface ScheduleCommon {
  /** Minutes before the due time that the alert fires; null = never alert (a plain to-do with a due date). */
  lead_min: number | null;
  /** "Remind me again" delay in minutes; null = the type's default. */
  snooze_min: number | null;
  /** null = the type's default. */
  missed_policy: MissedPolicy | null;
}

/** Due once, at `at` (ISO). */
export interface OnceSchedule extends ScheduleCommon {
  kind: "once";
  at: string;
}

/** Calendar repeat at a local wall-clock time, so "every day at 09:00" stays at 09:00 across DST. */
export interface RepeatSchedule extends ScheduleCommon {
  kind: "repeat";
  /** The first due moment (ISO); its local date anchors "every 2 weeks" and "monthly on the 31st". */
  at: string;
  /** "HH:mm" local. */
  local_time: string;
  freq: RepeatFreq;
  /** Every N days/weeks/months/years. */
  every: number;
  /** Weekly only; empty = the anchor's weekday. */
  byday: Weekday[];
  until_at: string | null;
}

/** Every N minutes, optionally only inside active hours ("08:00"–"22:00", may wrap midnight). */
export interface IntervalSchedule extends ScheduleCommon {
  kind: "interval";
  every_min: number;
  active_start: string | null;
  active_end: string | null;
}

export type Schedule = OnceSchedule | RepeatSchedule | IntervalSchedule;

/**
 * pending → firing (shown, waiting for an answer) → done / dismissed / snoozed (→ pending again later).
 * Alarms use ringing (re-rung every ALARM.repeatMin). skipped = paused or ignored interval, missed = found too late.
 */
export type OccurrenceState = "pending" | "firing" | "ringing" | "snoozed" | "done" | "dismissed" | "skipped" | "missed";

export interface Occurrence {
  id: number;
  action_id: number;
  /** The due moment; with action_id it is the occurrence's identity (UNIQUE), so it can never be created twice. */
  scheduled_for: string;
  /** When it should alert next; null = never (a to-do without a reminder). */
  fire_at: string | null;
  state: OccurrenceState;
  rings: number;
  fired_at: string | null;
  resolved_at: string | null;
}

export type DeliveryChannel = "scene" | "bubble" | "notification" | "overdue" | "missed";

export interface Delivery {
  id: number;
  occurrence_id: number;
  channel: DeliveryChannel;
  nudge_id: string;
  outcome: string | null;
  at: string;
}

/** An action with its schedule and the occurrence that is open now (or next), as lists and the chat see it. */
export interface ActionView extends Action {
  schedule: Schedule | null;
  next: Occurrence | null;
}

/** Everything needed to create or fully replace an action. */
export interface ActionInput {
  type: ActionType;
  title: string;
  notes?: string;
  tags?: string;
  priority?: ActionPriority;
  emoji?: string | null;
  alert_style?: AlertStyle | null;
  schedule: Schedule | null;
}
