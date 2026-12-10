// Local-time helpers shared by the backend and UI (single source for date keys and stamps).

export const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local-day key, e.g. "2026-10-24". */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Local "YYYY-MM-DDTHH:mm", the value format of <input type="datetime-local">. */
export const localStamp = (d = new Date()) => `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** ISO string → datetime-local value ("" when null). */
export const toLocalInput = (iso: string | null) => (iso ? localStamp(new Date(iso)) : "");

/** Midnight (local) of the day containing `d`. */
export function startOfDay(d = new Date()): Date {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  return m;
}

/** "HH:mm" → minutes since midnight. */
export const hmToMinutes = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Hour (local) when a "logical day" starts, so a 1 a.m. session still belongs to the previous day. */
export const DAY_START_HOUR = 4;

/** Logical-day key: like `dayKey`, but the day starts at 04:00 local time. */
export const logicalDayKey = (d = new Date()) => dayKey(new Date(d.getTime() - DAY_START_HOUR * 3_600_000));

/** 04:00 local that opens the logical day containing `d`. */
export function startOfLogicalDay(d = new Date()): Date {
  const s = startOfDay(new Date(d.getTime() - DAY_START_HOUR * 3_600_000));
  s.setHours(DAY_START_HOUR);
  return s;
}

/** 04:00 local that opens the next logical day (exclusive end of the one containing `d`). */
export function endOfLogicalDay(d = new Date()): Date {
  const e = startOfLogicalDay(d);
  e.setDate(e.getDate() + 1);
  return e;
}

/** True when `now` falls inside the "HH:mm" range [start, end); handles ranges that wrap past midnight. */
export function inTimeRange(now: Date, start: string, end: string): boolean {
  const n = now.getHours() * 60 + now.getMinutes();
  const a = hmToMinutes(start);
  const b = hmToMinutes(end);
  if (a === b) return false;
  return a < b ? n >= a && n < b : n >= a || n < b;
}

/** The next local moment at "HH:mm", strictly after `now`. */
export function nextClock(now: Date, hm: string): Date {
  const m = hmToMinutes(hm);
  const d = new Date(now);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}
