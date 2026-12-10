// The dashboard list's sections. Pure; order within a section is kept.
import { endOfDay } from "date-fns";
import type { ActionView } from "@shared/types/action";
import { dueOf, isInterval, isOverdue } from "./input";

export type GroupKey = "overdue" | "today" | "upcoming" | "every" | "none" | "paused" | "done";

export interface ActionGroup {
  key: GroupKey;
  title: string;
  items: ActionView[];
}

const TITLES: Record<GroupKey, string> = {
  overdue: "Overdue",
  today: "Today",
  upcoming: "Coming up",
  every: "On repeat",
  none: "Someday",
  paused: "Paused",
  done: "Done",
};

const ORDER: GroupKey[] = ["overdue", "today", "upcoming", "every", "none", "paused", "done"];

export function groupKey(v: ActionView, now = new Date()): GroupKey {
  if (v.status === "done") return "done";
  if (v.status === "paused") return "paused";
  if (isOverdue(v, now)) return "overdue";
  if (isInterval(v)) return "every";
  const due = dueOf(v);
  if (!due) return "none";
  return due.getTime() <= endOfDay(now).getTime() ? "today" : "upcoming";
}

/** Splits actions into sections, dropping empty ones. */
export function groupActions(items: ActionView[], now = new Date()): ActionGroup[] {
  const g = new Map<GroupKey, ActionView[]>();
  for (const v of items) {
    const k = groupKey(v, now);
    g.set(k, [...(g.get(k) ?? []), v]);
  }
  return ORDER.filter((k) => g.has(k)).map((k) => ({ key: k, title: TITLES[k], items: g.get(k) ?? [] }));
}
