// The action form's working copy and the pure conversions around it: view ⇄ draft ⇄ ActionInput, quick presets,
// and the one-line summary under the form. Each type only uses the fields it shows.
import type { ActionInput, ActionPriority, ActionType, ActionView, AlertStyle, Weekday } from "@shared/types/action";
import { toLocalInput } from "@shared/time";
import { parseWhen } from "../ai/time";
import { displayEmoji } from "../reminders";
import { isWorkweek, repeatFromChip, repeatOf, scheduleAt, scheduleEvery } from "./input";
import { leadLabel, repeatLabel, whenLabel } from "./describe";
import { minutesText } from "./schedule";
import { resolvePreset, type WhenPreset } from "./when";

export type RepeatChip = "never" | "daily" | "weekdays" | "weekly" | "monthly";
export type Entrance = Exclude<AlertStyle, "bubble">;

export interface ActionDraft {
  type: ActionType;
  title: string;
  notes: string;
  tags: string;
  priority: ActionPriority;
  whenPreset: WhenPreset;
  /** `datetime-local` value used when whenPreset is "pick". */
  whenPick: string;
  /** Typed time ("fri 5pm"); wins over the chips when non-empty. */
  whenText: string;
  /** Tasks: minutes before the due time to remind (null = don't). Reminders and alarms fire on time. */
  lead: number | null;
  repeat: RepeatChip;
  /** Weekly: which days (empty = the due date's weekday). */
  days: Weekday[];
  /** Reminders: at a time, or every N minutes. */
  mode: "at" | "every";
  every: number;
  /** Interval reminders only fire between these. */
  activeHours: boolean;
  activeStart: string;
  activeEnd: string;
  /** The buddy swings/walks in holding `emoji` instead of a plain bubble. Alarms always visit. */
  visit: boolean;
  entrance: Entrance;
  emoji: string | null;
}

export function emptyDraft(type: ActionType = "task"): ActionDraft {
  return {
    type,
    title: "",
    notes: "",
    tags: "",
    priority: 2,
    whenPreset: type === "task" ? "none" : "in1h",
    whenPick: "",
    whenText: "",
    lead: 0,
    repeat: "never",
    days: [],
    mode: "at",
    every: 60,
    activeHours: true,
    activeStart: "08:00",
    activeEnd: "22:00",
    visit: type !== "task",
    entrance: "swing",
    emoji: null,
  };
}

/** One-tap starting points shown under the type picker (they replace saved templates). */
export const PRESETS: { id: string; label: string; draft: Partial<ActionDraft> }[] = [
  { id: "water", label: "💧 Water every hour", draft: { type: "reminder", title: "Drink water", mode: "every", every: 60, visit: true, emoji: "obj:bottle" } },
  { id: "stretch", label: "💪 Stretch break", draft: { type: "reminder", title: "Stand up and stretch", mode: "every", every: 45, visit: true, emoji: "💪" } },
  { id: "meds", label: "💊 Meds at 9am", draft: { type: "reminder", title: "Take meds", whenPreset: "tomorrow9", repeat: "daily", visit: true, emoji: "💊" } },
  { id: "review", label: "📋 Weekly review", draft: { type: "task", title: "Weekly review", whenPreset: "nextMon9", repeat: "weekly", lead: 0 } },
];

/** Switching type keeps what was typed and resets what the new type doesn't use. */
export function withType(d: ActionDraft, type: ActionType): ActionDraft {
  const base = emptyDraft(type);
  return { ...base, title: d.title, notes: d.notes, tags: d.tags, emoji: d.emoji, whenPreset: d.whenPreset === "none" && type !== "task" ? base.whenPreset : d.whenPreset, whenPick: d.whenPick, whenText: d.whenText, repeat: d.repeat, days: d.days };
}

/** When the draft points at: a Date, null (no date) or "invalid" (typed text we couldn't read). */
export function resolveWhen(d: ActionDraft, now = new Date()): Date | null | "invalid" {
  if (d.whenText.trim()) return parseWhen(d.whenText, now) ?? "invalid";
  if (d.whenPreset === "pick") return d.whenPick ? new Date(d.whenPick) : null;
  return resolvePreset(d.whenPreset, now);
}

export const isEvery = (d: Pick<ActionDraft, "type" | "mode">): boolean => d.type === "reminder" && d.mode === "every";

export function viewToDraft(v: ActionView): ActionDraft {
  const s = v.schedule;
  const r = repeatOf(s);
  const due = s && s.kind !== "interval" ? new Date(v.next?.scheduled_for ?? s.at) : null;
  const visit = v.type === "alarm" || (!!v.alert_style && v.alert_style !== "bubble");
  return {
    ...emptyDraft(v.type),
    title: v.title,
    notes: v.notes,
    tags: v.tags,
    priority: v.priority,
    whenPreset: due ? "pick" : "none",
    whenPick: due ? toLocalInput(due.toISOString()) : "",
    lead: s && s.kind !== "interval" ? s.lead_min : 0,
    repeat: !r ? "never" : r.freq === "daily" ? "daily" : r.freq === "monthly" ? "monthly" : isWorkweek(r) ? "weekdays" : "weekly",
    days: r?.byday ?? [],
    mode: s?.kind === "interval" ? "every" : "at",
    every: s?.kind === "interval" ? s.every_min : 60,
    activeHours: s?.kind === "interval" ? !!s.active_start : true,
    activeStart: s?.kind === "interval" && s.active_start ? s.active_start : "08:00",
    activeEnd: s?.kind === "interval" && s.active_end ? s.active_end : "22:00",
    visit,
    entrance: v.alert_style && v.alert_style !== "bubble" ? v.alert_style : "swing",
    emoji: v.emoji,
  };
}

export type DraftResult = { ok: true; input: ActionInput } | { ok: false; error: string; field: "title" | "when" };

export function draftToInput(d: ActionDraft, now = new Date()): DraftResult {
  const title = d.title.trim();
  if (!title) return { ok: false, error: "Give it a name first", field: "title" };
  const visit = d.type === "alarm" || d.visit;
  const base = {
    type: d.type,
    title,
    notes: d.notes.trim(),
    tags: d.type === "task" ? d.tags : "",
    priority: d.type === "task" ? d.priority : 2,
    emoji: d.emoji,
    alert_style: visit ? d.entrance : ("bubble" as const),
  };
  if (isEvery(d)) {
    const active = d.activeHours && d.activeStart !== d.activeEnd ? { start: d.activeStart, end: d.activeEnd } : null;
    return { ok: true, input: { ...base, schedule: scheduleEvery(d.every, active) } };
  }
  const when = resolveWhen(d, now);
  if (when === "invalid") return { ok: false, error: "Couldn't read that time — try “tomorrow 9am” or “fri 5pm”", field: "when" };
  if (!when) {
    if (d.type !== "task") return { ok: false, error: d.type === "alarm" ? "When should it ring?" : "When should I remind you?", field: "when" };
    return { ok: true, input: { ...base, schedule: null } };
  }
  const repeat = d.repeat === "never" ? null : repeatFromChip(d.repeat, d.days, when);
  return { ok: true, input: { ...base, schedule: scheduleAt(when, repeat, d.type === "task" ? d.lead : 0) } };
}

const ENTRANCE: Record<Entrance, string> = { swing: "swings down", walk: "walks in", random: "pops in" };

/** Plain-English preview under the form: "Buddy swings down with 💧 every 1 h · 08:00–22:00". */
export function describeDraft(d: ActionDraft, now = new Date()): string {
  const visit = d.type === "alarm" || d.visit;
  const held = visit && d.emoji ? ` with ${displayEmoji(d.emoji)}` : "";
  const how = visit ? `Buddy ${ENTRANCE[d.entrance]}${held}` : "A bubble pops up";
  if (isEvery(d)) return `${how} every ${minutesText(d.every)}${d.activeHours ? ` · only ${d.activeStart}–${d.activeEnd}` : ""}`;
  const when = resolveWhen(d, now);
  if (when === "invalid") return "Hmm, I can't read that time yet.";
  if (!when) return d.type === "task" ? "On your list with no time — Buddy won't interrupt you." : "Pick a time.";
  const r = draftToInput(d, now);
  const repeat = r.ok && r.input.schedule?.kind === "repeat" ? ` · ${repeatLabel(r.input.schedule)}` : "";
  if (d.type === "alarm") return `⏰ Rings ${whenLabel(when, now)} until you stop it${repeat}`;
  if (d.type === "task" && d.lead == null) return `Due ${whenLabel(when, now)} · no reminder${repeat}`;
  const lead = d.type === "task" && d.lead ? ` (${leadLabel(d.lead)})` : "";
  return `${how} ${whenLabel(when, now)}${lead}${repeat}`;
}
