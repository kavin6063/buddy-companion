// The nudge gatekeeper's vocabulary. Every unprompted line the buddy says is a Nudge (PRD §2.4).

/** 0 = user-set reminders, 1 = important (briefing, battery), 2 = helpful, 3 = chatty (small talk). */
export type Priority = 0 | 1 | 2 | 3;

export type NudgeResult = "shown" | "queued" | "dropped";
/** `expired`: the bubble timed out untouched (logged, but not a dismissal for the back-off). */
export type NudgeOutcome = NudgeResult | "dismissed" | "acted" | "expired";

export interface Nudge<P = unknown> {
  /** Stable per logical event, e.g. "brief-2026-10-27"; a queued nudge with the same id is replaced. */
  id: string;
  kind: string;
  priority: Priority;
  /** What to show; the manager never looks inside. */
  payload: P;
  /** Epoch ms after which a queued nudge is discarded (defaults per priority, see QUEUE_TTL_MS). */
  expiresAt?: number;
  /** Minimum time between two shown nudges of this kind. */
  cooldownMs?: number;
  /** Most nudges of this kind per logical day. */
  dailyCap?: number;
  /** Ignore the global gap (it still counts towards it); the kind's own cooldown/cap still apply. */
  ownGap?: boolean;
}

/** What the gatekeeper does with a nudge right now. */
export type Decision = "show" | "notify" | "silent-notify" | "queue" | "delay" | "drop";

export type DndMode = "soft" | "strict";

/** The user's attention state, sampled by the overlay for each decision. */
export interface Attention {
  dnd: DndMode | null;
  fullscreen: boolean;
  quietHours: boolean;
  /** Keyboard/mouse input in the last few seconds. */
  typing: boolean;
  /** A P1 bubble (briefing, battery) is on screen. */
  p1Visible: boolean;
  /** Gentle mode (a low mood today): chatter is dropped and the gap is doubled; P1 is unchanged. */
  gentle?: boolean;
}
