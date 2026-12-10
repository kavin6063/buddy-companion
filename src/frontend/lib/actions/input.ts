// Building schedules: the one place the form, the chat and imports turn "when + repeat" into a Schedule.
// Pure, so every entry point creates exactly the same thing for the same request.
import type { ActionView, RepeatFreq, Schedule, Weekday } from "@shared/types/action";
import { clockOf, WEEKDAYS, weekdayOf, WORKDAYS } from "./schedule";

/** The calendar part of a repeat: what the form's chips and the chat's "every monday" both reduce to. */
export interface RepeatRule {
  freq: RepeatFreq;
  every: number;
  byday: Weekday[];
}

const FREQS: Record<string, RepeatFreq> = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" };
const isWeekday = (s: string): s is Weekday => WEEKDAYS.some((w) => w === s);

/** An RRULE body ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR") as a RepeatRule; null for anything it can't express. */
export function parseRule(rule: string | null | undefined): RepeatRule | null {
  if (!rule) return null;
  const parts = new Map(
    rule
      .replace(/^RRULE:/i, "")
      .toUpperCase()
      .split(";")
      .map((kv): [string, string] => {
        const [k, v = ""] = kv.split("=");
        return [k.trim(), v.trim()];
      }),
  );
  const freq = FREQS[parts.get("FREQ") ?? ""];
  if (!freq) return null;
  const every = Math.max(1, Number(parts.get("INTERVAL") ?? 1) || 1);
  const byday = (parts.get("BYDAY") ?? "").split(",").map((d) => d.trim().slice(-2)).filter(isWeekday);
  return { freq, every, byday: freq === "weekly" ? byday : [] };
}

/** A RepeatRule as an RRULE body, for exports ("FREQ=WEEKLY;BYDAY=MO,FR"); parseRule reads it back. */
export function ruleText(r: RepeatRule): string {
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.every > 1) parts.push(`INTERVAL=${r.every}`);
  if (r.byday.length) parts.push(`BYDAY=${r.byday.join(",")}`);
  return parts.join(";");
}

/** Due once at `due`, or repeating from it. Alerts `leadMin` minutes before (null = never alerts). */
export function scheduleAt(due: Date, repeat: RepeatRule | null, leadMin: number | null, untilAt: string | null = null): Schedule {
  const common = { lead_min: leadMin, snooze_min: null, missed_policy: null };
  if (!repeat) return { kind: "once", at: due.toISOString(), ...common };
  return { kind: "repeat", at: due.toISOString(), local_time: clockOf(due), freq: repeat.freq, every: repeat.every, byday: repeat.byday, until_at: untilAt, ...common };
}

/** Every `everyMin` minutes, optionally only between `start` and `end` ("HH:mm"). */
export function scheduleEvery(everyMin: number, active: { start: string; end: string } | null, snoozeMin: number | null = null): Schedule {
  return { kind: "interval", every_min: everyMin, active_start: active?.start ?? null, active_end: active?.end ?? null, lead_min: 0, snooze_min: snoozeMin, missed_policy: null };
}

/** The repeat part of a schedule (null for one-offs and intervals). */
export const repeatOf = (s: Schedule | null): RepeatRule | null => (s?.kind === "repeat" ? { freq: s.freq, every: s.every, byday: s.byday } : null);

/** Same "every weekday" whichever way it was written. */
export function sameRepeat(a: RepeatRule | null, b: RepeatRule | null): boolean {
  if (!a || !b) return a === b;
  return a.freq === b.freq && a.every === b.every && [...a.byday].sort().join() === [...b.byday].sort().join();
}

/** The due moment of the open/next occurrence. */
export const dueOf = (v: Pick<ActionView, "next">): Date | null => (v.next ? new Date(v.next.scheduled_for) : null);

/** A task whose open occurrence is past its due time. Reminders and alarms are never "overdue": they ring or get missed. */
export function isOverdue(v: Pick<ActionView, "type" | "status" | "next">, now = new Date()): boolean {
  if (v.type !== "task" || v.status !== "active" || !v.next || v.next.state === "done") return false;
  return new Date(v.next.scheduled_for) < now;
}

/** Repeating every N minutes. */
export const isInterval = (v: Pick<ActionView, "schedule">): boolean => v.schedule?.kind === "interval";

/** "Repeat" chip ids → rules. */
export function repeatFromChip(chip: "daily" | "weekdays" | "weekly" | "monthly", days: Weekday[], due: Date): RepeatRule {
  switch (chip) {
    case "daily":
      return { freq: "daily", every: 1, byday: [] };
    case "weekdays":
      return { freq: "weekly", every: 1, byday: [...WORKDAYS] };
    case "weekly":
      return { freq: "weekly", every: 1, byday: days.length ? days : [weekdayOf(due)] };
    case "monthly":
      return { freq: "monthly", every: 1, byday: [] };
  }
}

/** Is a repeat schedule's rule exactly the "weekdays" chip? */
export const isWorkweek = (r: RepeatRule): boolean => r.freq === "weekly" && r.every === 1 && sameRepeat(r, { freq: "weekly", every: 1, byday: [...WORKDAYS] });
