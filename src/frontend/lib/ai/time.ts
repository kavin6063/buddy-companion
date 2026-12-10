// Lenient date parsing for model / user supplied strings.
import { localStamp, startOfDay } from "@shared/time";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function applyTime(d: Date, h: number, m: number, ampm?: string) {
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  d.setHours(h, m, 0, 0);
  return d;
}

const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
const NUMBER_WORD = `(?:(?:${Object.keys(TENS).join("|")})(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?|${Object.keys(ONES).sort((a, b) => b.length - a.length).join("|")})`;
// "30 seconds", "5 mins", "2 hours", "3 days", "a week": every unit a duration can be given in.
const UNIT = "(?:sec(?:ond)?s?|min(?:ute)?s?|h(?:ou)?rs?|hours?|days?|weeks?)";

const unitMs = (unit: string): number => (unit.startsWith("s") ? 1000 : unit.startsWith("m") ? 60_000 : unit.startsWith("h") ? 3_600_000 : unit.startsWith("d") ? 86_400_000 : 604_800_000);
const QTY = `(?:\\d+(?:\\.\\d+)?|an?|half\\s+an?|${NUMBER_WORD})`;
const IN_DURATION = new RegExp(`\\b(?:in|after)\\s+(${QTY})\\s*(${UNIT})\\b`, "gi");
const DURATION_AHEAD = new RegExp(`\\b(${QTY})\\s*(${UNIT})\\s+(?:from\\s+now|later)\\b`, "gi");

/** "five" → 5, "forty five" / "forty-five" → 45 (one to nineteen, and twenty to sixty with an optional ones word); null for anything else. */
export function numberFromWords(words: string): number | null {
  const parts = words.trim().toLowerCase().split(/[\s-]+/);
  if (parts.length === 1) return ONES[parts[0]] ?? TENS[parts[0]] ?? null;
  if (parts.length === 2 && parts[0] in TENS && parts[1] in ONES && ONES[parts[1]] < 10) return TENS[parts[0]] + ONES[parts[1]];
  return null;
}

/** Spoken durations in the one form the parsers read: "in one minute", "after five minutes", "an hour later" → "in 1 minute", "in 5 minutes", "in an hour". */
export function canonicalRelative(text: string): string {
  const canon = (_: string, qty: string, unit: string) => `in ${numberFromWords(qty) ?? qty} ${unit}`;
  return text.replace(IN_DURATION, canon).replace(DURATION_AHEAD, canon);
}

/** Parses ISO strings and phrases like "tomorrow 9am", "in 2 hours", "friday at 17:30", "tonight". */
export function parseWhen(input: unknown, now = new Date()): Date | null {
  if (input == null || input === "") return null;
  const s = canonicalRelative(String(input).trim().toLowerCase());
  if (!s || s === "null" || s === "none") return null;

  // ISO-ish: 2026-10-25 or 2026-10-25T09:00(:00)(Z)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
    const d = new Date(dateOnly ? `${s}T09:00:00` : s.toUpperCase().replace(" ", "T"));
    return isNaN(d.getTime()) ? null : d;
  }

  const rel = s.match(new RegExp(`^in\\s+(\\d+|an?|half an?)\\s*(${UNIT})$`));
  if (rel) {
    const n = rel[1].startsWith("half") ? 0.5 : /^an?$/.test(rel[1]) ? 1 : Number(rel[1]);
    const unit = rel[2];
    return new Date(now.getTime() + n * unitMs(unit));
  }

  const d = new Date(now);
  let rest = s;
  let dayMatched = false;
  if (rest.startsWith("today")) {
    rest = rest.slice(5);
    dayMatched = true;
  } else if (rest.startsWith("tonight")) {
    rest = rest.slice(7);
    applyTime(d, 20, 0);
    dayMatched = true;
  } else if (rest.startsWith("tomorrow")) {
    rest = rest.slice(8);
    d.setDate(d.getDate() + 1);
    applyTime(d, 9, 0);
    dayMatched = true;
  } else {
    const wd = WEEKDAYS.findIndex((w) => rest.startsWith(w) || rest.startsWith("next " + w));
    if (wd >= 0) {
      rest = rest.replace(/^(next\s+)?\w+/, "");
      let delta = (wd - d.getDay() + 7) % 7;
      if (delta === 0) delta = 7;
      d.setDate(d.getDate() + delta);
      applyTime(d, 9, 0);
      dayMatched = true;
    }
  }

  const t = rest.trim().replace(/^at\s+/, "").match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (t) {
    applyTime(d, Number(t[1]), Number(t[2] ?? 0), t[3]);
    // bare time already passed today → tomorrow
    if (!dayMatched && d <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  if (dayMatched && !rest.trim()) return d;
  const fallback = new Date(String(input));
  return isNaN(fallback.getTime()) ? null : fallback;
}

export function toRRule(input: unknown): string | null {
  if (!input) return null;
  const s = String(input).trim().toLowerCase();
  if (!s || s === "none" || s === "null" || s === "false") return null;
  if (s.includes("freq=")) return String(input).replace(/^RRULE:/i, "").toUpperCase();
  if (s.startsWith("weekday")) return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
  if (s.startsWith("daily") || s === "every day") return "FREQ=DAILY";
  if (s.startsWith("weekly") || s === "every week") return "FREQ=WEEKLY";
  if (s.startsWith("monthly") || s === "every month") return "FREQ=MONTHLY";
  const wd = WEEKDAYS.findIndex((w) => s.includes(w));
  if (wd >= 0) return `FREQ=WEEKLY;BYDAY=${WEEKDAYS[wd].slice(0, 2).toUpperCase()}`;
  return null;
}

export { localStamp };

const DAY_WORD = /\b(today|tonight|tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/;
const CLOCK = /\b(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon|midnight)\b/;
const RELATIVE = new RegExp(`\\bin\\s+(?:\\d+|an?|half an?)\\s*${UNIT}\\b`);

/** Reads the time straight from the user's own words ("call mom at 6pm", "in 20 minutes", "friday 9am"). */
export function extractWhenFromText(text: string, now = new Date()): Date | null {
  const t = canonicalRelative(text.toLowerCase());
  const rel = t.match(RELATIVE);
  if (rel) return parseWhen(rel[0], now);
  const day = t.match(DAY_WORD)?.[1];
  let clock = t.match(CLOCK)?.[1];
  if (clock === "noon") clock = "12pm";
  if (clock === "midnight") clock = "12am";
  if (!day && !clock) return null;
  return parseWhen([day, clock].filter(Boolean).join(" "), now);
}

/** "today at 6:00 PM", "tomorrow at 9:00 AM", "on Friday at 5:30 PM", "on 3 Nov at 10:00 AM". */
export function describeWhen(d: Date, now = new Date()): string {
  const day0 = startOfDay(now);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - day0.getTime()) / 86_400_000);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day =
    diff === 0
      ? "today"
      : diff === 1
        ? "tomorrow"
        : diff > 1 && diff < 7
          ? `on ${d.toLocaleDateString("en-US", { weekday: "long" })}`
          : `on ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
  return `${day} at ${time}`;
}

/** "every 30 minutes" → 30, "every 2 hours" → 120, "every hour" → 60, "every half hour" → 30. */
export function extractEveryMinutes(text: string): number | null {
  const t = text.toLowerCase();
  if (/\bevery\s+half\s+(an\s+)?hour\b/.test(t)) return 30;
  const m = t.match(/\bevery\s+(\d+(?:\.\d+)?|an?|one)?\s*(min(?:ute)?s?|hours?|hrs?|h)\b/);
  if (!m) return null;
  const n = !m[1] || /^(an?|one)$/.test(m[1]) ? 1 : Number(m[1]);
  const mins = m[2].startsWith("m") ? n : n * 60;
  return mins >= 1 && mins <= 24 * 60 ? Math.round(mins) : null;
}
