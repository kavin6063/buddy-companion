// "When" chips and "remind me" offsets for the action form. Pure (the clock is passed in).
import { addDays, addHours, nextMonday, set } from "date-fns";

export type WhenPreset = "none" | "in1h" | "evening" | "tomorrow9" | "nextMon9" | "pick";

export const WHEN_PRESETS: { id: WhenPreset; label: string; hint: string }[] = [
  { id: "in1h", label: "In 1h", hint: "One hour from now" },
  { id: "evening", label: "This evening", hint: "Today at 18:00 (tomorrow if it's already later)" },
  { id: "tomorrow9", label: "Tomorrow 9am", hint: "Tomorrow at 09:00" },
  { id: "nextMon9", label: "Next Mon", hint: "Next Monday at 09:00" },
  { id: "pick", label: "Pick…", hint: "Choose an exact date and time" },
];

const at = (d: Date, h: number, m = 0): Date => set(d, { hours: h, minutes: m, seconds: 0, milliseconds: 0 });

/** The moment a preset stands for. `none` and `pick` (chosen elsewhere) return null. */
export function resolvePreset(id: WhenPreset, now = new Date()): Date | null {
  switch (id) {
    case "in1h":
      return set(addHours(now, 1), { seconds: 0, milliseconds: 0 });
    case "evening": {
      const e = at(now, 18);
      return e > now ? e : addDays(e, 1);
    }
    case "tomorrow9":
      return at(addDays(now, 1), 9);
    case "nextMon9":
      return at(nextMonday(now), 9);
    default:
      return null;
  }
}

/** Minutes before a task's due time that the buddy shows up; null = don't remind. */
export const LEAD_CHOICES: { value: number | null; label: string }[] = [
  { value: 0, label: "At time" },
  { value: 10, label: "10 min before" },
  { value: 60, label: "1 h before" },
  { value: 1440, label: "1 day before" },
  { value: null, label: "Don't remind" },
];

/** "Every…" choices for interval reminders, in minutes. */
export const EVERY_CHOICES = [15, 30, 45, 60, 90, 120] as const;
