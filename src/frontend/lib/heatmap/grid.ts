// A year calendar laid out GitHub-style (weeks are columns, Sunday on top), used by the Developer heatmap.
// What goes in a cell is the caller's. Pure, so the date edge cases (month starts, DST) are unit tested.
import { addDays, addWeeks, format, startOfWeek } from "date-fns";
import { dayKey } from "@shared/time";

export interface MonthLabel {
  /** Column the month starts at. */
  column: number;
  label: string;
}

export interface CalendarGrid<T> {
  /** One entry per week, oldest first; seven slots Sunday to Saturday, null after today. */
  columns: (T | null)[][];
  months: MonthLabel[];
}

/** "2026-10-27" → that day at noon local time (noon, so no daylight-saving shift can move it to another date). */
export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

/** The `weeks` weeks ending with the week of `todayKey`; `cellFor` fills each day up to today. */
export function calendarGrid<T>(todayKey: string, weeks: number, cellFor: (key: string, isToday: boolean) => T): CalendarGrid<T> {
  const today = parseDayKey(todayKey);
  const first = startOfWeek(addWeeks(today, -(weeks - 1)), { weekStartsOn: 0 });
  const columns: (T | null)[][] = [];
  const months: MonthLabel[] = [];
  let lastMonth = -1;
  for (let c = 0; c < weeks; c++) {
    const top = addDays(first, c * 7);
    if (top.getMonth() !== lastMonth) {
      lastMonth = top.getMonth();
      months.push({ column: c, label: format(top, "MMM") });
    }
    const column: (T | null)[] = [];
    for (let r = 0; r < 7; r++) {
      const key = dayKey(addDays(top, r));
      column.push(key > todayKey ? null : cellFor(key, key === todayKey));
    }
    columns.push(column);
  }
  // a month that starts within the last columns of the first stretch would put two labels on top of each other
  if (months.length > 1 && months[1].column - months[0].column < 3) months.shift();
  return { columns, months };
}
