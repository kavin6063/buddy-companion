// Tasks, reminders and alarms over HTTP: the same call surface the UI used when
// the model lived in the webview, now answered by the Python backend. The server
// broadcasts data-changed itself, so these do not emit.
import type { ActionInput, ActionView } from "@shared/types/action";
import { req } from "@lib/net/sidecar";

export interface ActionFilter {
  status?: "open" | "done" | "all";
  search?: string;
  dueBefore?: string;
  limit?: number;
}

/** Scene/bubble answers; mirrors backend/actions lifecycle events. */
export interface ResolveEvent {
  type: "done" | "snooze" | "dismiss" | "pause" | "timeout";
  minutes?: number;
}

const q = (f: ActionFilter = {}): string => {
  const p = new URLSearchParams();
  p.set("status", f.status ?? "open");
  if (f.search) p.set("search", f.search);
  if (f.dueBefore) p.set("due_before", f.dueBefore);
  if (f.limit) p.set("limit", String(f.limit));
  return `?${p.toString()}`;
};

export const listActions = (f: ActionFilter = {}): Promise<ActionView[]> => req("GET", `/actions${q(f)}`);
export const getAction = (id: number): Promise<ActionView | null> => req("GET", `/actions/${id}`);
export const createAction = (input: ActionInput): Promise<ActionView> => req("POST", "/actions", input);
export const updateAction = (id: number, input: ActionInput): Promise<ActionView | null> => req("PUT", `/actions/${id}`, input);
export const deleteAction = (id: number): Promise<void> => req("DELETE", `/actions/${id}`);
export const completeAction = (id: number): Promise<ActionView | null> => req("POST", `/actions/${id}/complete`);
export const reopenAction = (id: number): Promise<ActionView | null> => req("POST", `/actions/${id}/reopen`);
export const snoozeAction = (id: number, until: Date): Promise<ActionView | null> => req("POST", `/actions/${id}/snooze`, { until: until.toISOString() });
export const setPaused = (id: number, paused: boolean): Promise<ActionView | null> => req("POST", `/actions/${id}/paused`, { paused });
export const addReminder = (id: number, at: Date): Promise<ActionView | null> => req("POST", `/actions/${id}/reminder`, { at: at.toISOString() });
export const resolveOccurrence = (occurrenceId: number, ev: ResolveEvent): Promise<ActionView | null> => req("POST", `/occurrences/${occurrenceId}/resolve`, ev);
export const allTags = (): Promise<string[]> => req("GET", "/actions/tags");
export const actionStats = (): Promise<{ open: number; doneToday: number; overdue: number }> => req("GET", "/actions/stats");
export const overdueActions = (): Promise<ActionView[]> => req("GET", "/actions/overdue");
export const waterCountToday = async (): Promise<number> => (await req<{ today: number }>("GET", "/water/count")).today;
