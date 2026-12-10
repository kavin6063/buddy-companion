// Sleep mode: the buddy dozes off after a while without being interacted with (not system-wide input, so it also
// sleeps while you code). Pure, so the timing rules are testable without timers.

/** Choices offered in Settings; "0" turns automatic sleep off. */
export const SLEEP_OPTIONS_MIN = ["0", "1", "5", "10", "30", "60"] as const;
export const DEFAULT_SLEEP_MIN = 5;

/** `sleep_after_min` config value → timeout in ms, or null when sleep is off. Anything unreadable means the default. */
export function sleepTimeoutMs(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return DEFAULT_SLEEP_MIN * 60_000;
  const min = Number(value);
  if (!Number.isFinite(min) || min < 0) return DEFAULT_SLEEP_MIN * 60_000;
  return min === 0 ? null : min * 60_000;
}

export interface SleepInput {
  now: number;
  /** Last click/tap/drag on the buddy (reminders and speech never count). */
  lastInteraction: number;
  timeoutMs: number | null;
}

/** True once the buddy has gone `timeoutMs` without an interaction. */
export function shouldSleep({ now, lastInteraction, timeoutMs }: SleepInput): boolean {
  return timeoutMs !== null && now - lastInteraction >= timeoutMs;
}
