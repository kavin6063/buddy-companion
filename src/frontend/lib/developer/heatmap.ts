// The activity heatmap's maths: the calendar grid (GitHub-style: weeks are columns, Sunday on top), heat levels and the
// duration text. Pure, so the date edge cases (month starts, DST) are unit tested. Day keys are the backend's logical days.
import { format } from "date-fns";
import { calendarGrid, parseDayKey, type CalendarGrid, type MonthLabel } from "@lib/heatmap/grid";

export type Metric = "active" | "coding";
export type Thresholds = readonly [number, number, number];

export interface DayTime {
  day: string;
  activeS: number;
  codingS: number;
}

export interface HeatCell {
  day: string;
  /** 0 = no time, 1 (lightest: visited) to 4 (brightest). */
  level: number;
  activeS: number;
  codingS: number;
  today: boolean;
}

export type HeatGrid = CalendarGrid<HeatCell>;

/** Rows that carry a weekday label (Mon, Wed, Fri), as on GitHub. */
export const WEEKDAY_LABELS: readonly (string | null)[] = [null, "Mon", null, "Wed", null, "Fri", null];

export { parseDayKey, type MonthLabel };

/** 0 for a day with no time, then 1 + how many cut points the time is above. */
export function levelFor(seconds: number, thresholds: Thresholds): number {
  if (seconds <= 0) return 0;
  return 1 + thresholds.filter((t) => seconds > t).length;
}

/** "45s", "12m", "2h 05m": the way the tooltip and the table show time. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** "Mon, 27 Oct" */
export function formatDay(key: string): string {
  return format(parseDayKey(key), "EEE, d MMM");
}

/** The grid for the `weeks` weeks ending with the week of `todayKey`. Days after today are empty slots. */
export function buildGrid(todayKey: string, days: readonly DayTime[], thresholds: Thresholds, metric: Metric, weeks = 53): HeatGrid {
  const byDay = new Map(days.map((d) => [d.day, d]));
  return calendarGrid(todayKey, weeks, (key, today) => {
    const t = byDay.get(key);
    const activeS = t?.activeS ?? 0;
    const codingS = t?.codingS ?? 0;
    return { day: key, level: levelFor(metric === "coding" ? codingS : activeS, thresholds), activeS, codingS, today };
  });
}
