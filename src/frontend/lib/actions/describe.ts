// Plain-English labels for schedules and due times, shared by the dashboard list, the form summary and the chat.
import { addDays, format, formatDistanceToNowStrict, isSameDay } from "date-fns";
import type { Schedule, Weekday } from "@shared/types/action";
import { isWorkweek, repeatOf } from "./input";
import { minutesText, WEEKDAYS, weekdayOf } from "./schedule";

const DAY_NAME: Record<Weekday, string> = { MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat", SU: "Sun" };

/** "today 09:00", "tomorrow 18:00", "Fri 17:00", "Mon 3 Nov, 09:00". */
export function whenLabel(d: Date, now = new Date()): string {
  const time = format(d, "HH:mm");
  if (isSameDay(d, now)) return `today ${time}`;
  if (isSameDay(d, addDays(now, 1))) return `tomorrow ${time}`;
  const days = (d.getTime() - now.getTime()) / 86_400_000;
  return days > 0 && days < 6 ? format(d, "EEE HH:mm") : format(d, "EEE d MMM, HH:mm");
}

export const relativeLabel = (iso: string): string => formatDistanceToNowStrict(new Date(iso), { addSuffix: true });

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** "every day", "weekdays", "every Mon, Wed", "every 2 weeks on Fri", "monthly on the 31st", "every year on 3 Mar". */
export function repeatLabel(s: Schedule | null): string {
  const r = repeatOf(s);
  if (!r || s?.kind !== "repeat") return "";
  const anchor = new Date(s.at);
  const n = r.every;
  switch (r.freq) {
    case "daily":
      return n === 1 ? "every day" : `every ${n} days`;
    case "weekly": {
      if (isWorkweek(r)) return "weekdays";
      if (r.byday.length === 7) return "every day";
      const days = WEEKDAYS.filter((d) => (r.byday.length ? r.byday : [weekdayOf(anchor)]).includes(d)).map((d) => DAY_NAME[d]).join(", ");
      return n === 1 ? `every ${days}` : `every ${n} weeks on ${days}`;
    }
    case "monthly":
      return `${n === 1 ? "monthly" : `every ${n} months`} on the ${ordinal(anchor.getDate())}`;
    case "yearly":
      return `${n === 1 ? "every year" : `every ${n} years`} on ${format(anchor, "d MMM")}`;
  }
}

/** One line for a schedule: "every day at 09:00", "every 45 min · 08:00–22:00", "tomorrow 09:00". */
export function scheduleLabel(s: Schedule | null, now = new Date()): string {
  if (!s) return "";
  switch (s.kind) {
    case "once":
      return whenLabel(new Date(s.at), now);
    case "repeat":
      return `${repeatLabel(s)} at ${s.local_time}${s.until_at ? ` until ${format(new Date(s.until_at), "d MMM")}` : ""}`;
    case "interval":
      return `every ${minutesText(s.every_min)}${s.active_start && s.active_end ? ` · ${s.active_start}–${s.active_end}` : ""}`;
  }
}

/** "10 min before", "1 h before", "at the time". */
export function leadLabel(min: number | null): string {
  if (min == null) return "no reminder";
  if (min === 0) return "at the time";
  return min === 1440 ? "1 day before" : `${minutesText(min)} before`;
}
