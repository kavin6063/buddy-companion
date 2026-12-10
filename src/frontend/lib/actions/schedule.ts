// When an action is due: calendar repeats at local wall-clock time, intervals clamped into active hours.
// Pure (the clock is passed in), so DST, month ends and restarts are unit tested.
import type { IntervalSchedule, RepeatSchedule, Schedule, Weekday } from "@shared/types/action";
import { hmToMinutes, inTimeRange, nextClock, pad2, startOfDay } from "@shared/time";

/** Monday first, matching the UI's chips. */
export const WEEKDAYS: readonly Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export const WORKDAYS: readonly Weekday[] = ["MO", "TU", "WE", "TH", "FR"];

export const weekdayOf = (d: Date): Weekday => WEEKDAYS[(d.getDay() + 6) % 7];

/** "HH:mm" of a moment, local. */
export const clockOf = (d: Date): string => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** `day` (any time on it) at the local wall time "HH:mm". A time skipped by a DST jump lands just after it. */
export function localAt(day: Date, hm: string): Date {
  const m = hmToMinutes(hm);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60, 0, 0);
}

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a: Date, b: Date): number => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);
const daysIn = (y: number, m: number): number => new Date(y, m + 1, 0).getDate();
const mondayOf = (d: Date): Date => addDays(d, -((d.getDay() + 6) % 7));

/** Does the calendar rule land on this local day? */
function onDay(s: RepeatSchedule, day: Date, anchor: Date): boolean {
  if (day < startOfDay(anchor)) return false;
  const every = Math.max(1, s.every);
  switch (s.freq) {
    case "daily":
      return dayDiff(day, anchor) % every === 0;
    case "weekly": {
      const days = s.byday.length ? s.byday : [weekdayOf(anchor)];
      return days.includes(weekdayOf(day)) && (dayDiff(mondayOf(day), mondayOf(anchor)) / 7) % every === 0;
    }
    case "monthly": {
      const months = (day.getFullYear() - anchor.getFullYear()) * 12 + day.getMonth() - anchor.getMonth();
      // "monthly on the 31st" falls on the last day of shorter months
      return months % every === 0 && day.getDate() === Math.min(anchor.getDate(), daysIn(day.getFullYear(), day.getMonth()));
    }
    case "yearly": {
      const years = day.getFullYear() - anchor.getFullYear();
      return years % every === 0 && day.getMonth() === anchor.getMonth() && day.getDate() === Math.min(anchor.getDate(), daysIn(day.getFullYear(), day.getMonth()));
    }
  }
}

/** Longest stretch to search for the next slot (a yearly rule every few years still fits). */
const MAX_SEARCH_DAYS = 366 * 8;

/** The first slot of a calendar repeat strictly after `after`, or null once it has ended. */
export function repeatSlotAfter(s: RepeatSchedule, after: Date): Date | null {
  const anchor = new Date(s.at);
  let day = startOfDay(after < anchor ? anchor : after);
  for (let i = 0; i < MAX_SEARCH_DAYS; i++, day = addDays(day, 1)) {
    if (!onDay(s, day, anchor)) continue;
    const t = localAt(day, s.local_time);
    if (t <= after) continue;
    return s.until_at && t > new Date(s.until_at) ? null : t;
  }
  return null;
}

/**
 * The due moment of the next occurrence to create. `last` is the previous occurrence's due moment (null = none yet).
 * After a long absence it returns the most recent slot already passed rather than every missed one, so a closed
 * laptop never produces a backlog: the missed-event policy then decides what to do with that single late slot.
 */
export function nextRepeatDue(s: RepeatSchedule, last: Date | null, now: Date): Date | null {
  let due = repeatSlotAfter(s, last ?? new Date(new Date(s.at).getTime() - 1));
  for (let i = 0; due && i < MAX_SEARCH_DAYS; i++) {
    const after = repeatSlotAfter(s, due);
    if (!after || after > now) break;
    due = after;
  }
  return due;
}

/** `t` if it's inside the active hours, otherwise the next time they start. */
export function intoActiveHours(t: Date, s: Pick<IntervalSchedule, "active_start" | "active_end">): Date {
  if (!s.active_start || !s.active_end || s.active_start === s.active_end) return t;
  return inTimeRange(t, s.active_start, s.active_end) ? t : nextClock(t, s.active_start);
}

/** The next interval due time: one interval after `base` (the last answer, or now), never in the past. */
export function nextIntervalDue(s: IntervalSchedule, base: Date, now: Date): Date {
  const t = new Date(Math.max(base.getTime() + s.every_min * 60_000, now.getTime()));
  return intoActiveHours(t, s);
}

/** When the alert for a due moment fires; null = this schedule never alerts. */
export function fireAtFor(s: Schedule, due: Date): Date | null {
  if (s.lead_min == null) return null;
  return new Date(due.getTime() - s.lead_min * 60_000);
}

/** Is the schedule a series (it keeps making occurrences)? */
export const isSeries = (s: Schedule | null): boolean => s?.kind === "repeat" || s?.kind === "interval";

/** Minutes, written short: 45 → "45 min", 120 → "2 h", 90 → "1 h 30 min". */
export function minutesText(min: number): string {
  if (min < 60) return `${min} min`;
  return min % 60 === 0 ? `${min / 60} h` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
