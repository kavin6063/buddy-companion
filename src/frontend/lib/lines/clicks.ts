// Clicking the buddy (PRD §3.3, §3.10): a single click gets a line, a double click opens the chat, rapid pokes become
// "okay okay!" with a cooldown. Pure, clock injected.

export const CLICKS = {
  /** A second click this soon is a double click (it opens the chat). */
  doubleMs: 280,
  /** Lines from clicks are at least this far apart. */
  debounceMs: 600,
  manyCount: 5,
  manyWindowMs: 6000,
  manyCooldownMs: 10_000,
} as const;

export interface ClickTrack {
  times: number[];
  /** No "click.many" line again before this. */
  manyUntil: number;
}

export const freshClicks = (): ClickTrack => ({ times: [], manyUntil: 0 });

/** Records a click; `many` is true on the 5th click inside 6 s (then not again for 10 s). */
export function registerClick(t: ClickTrack, now: number): { track: ClickTrack; many: boolean } {
  const times = [...t.times.filter((x) => now - x < CLICKS.manyWindowMs), now];
  if (times.length >= CLICKS.manyCount && now >= t.manyUntil) return { track: { times: [], manyUntil: now + CLICKS.manyCooldownMs }, many: true };
  return { track: { ...t, times }, many: false };
}

export type ClickAction = "line" | "many" | "open-chat" | "close-chat";

/**
 * What a click does. `sinceLast` is the time since the previous click on the buddy. While the chat is open a single
 * click closes it (as before); otherwise a single click gets a line and the second click of a double opens the chat.
 */
export function clickAction(o: { many: boolean; sinceLast: number; chatOpen: boolean }): ClickAction {
  if (o.many) return "many";
  if (o.chatOpen) return "close-chat";
  return o.sinceLast < CLICKS.doubleMs ? "open-chat" : "line";
}
