export type TriggerType =
  | "task.created"
  | "task.completed"
  | "task.overdue"
  | "habit.logged"
  | "habit.streak_broken"
  | "focus.started"
  | "focus.ended"
  | "time.daily"
  | "git.pushed";

export type ActionType = "create_task" | "notify" | "open_url" | "buddy_say";

export type ConditionOp = "eq" | "neq" | "contains" | "gt" | "lt" | "gte" | "lte";

export interface Trigger {
  type: TriggerType;
  params?: Record<string, string | number>;
}
export interface Condition {
  field: string; // dot path into event payload e.g. "task.title"
  op: ConditionOp;
  value: string | number;
}
export interface Action {
  type: ActionType;
  params: Record<string, string | number>;
}

export interface RecipeDef {
  trigger: Trigger;
  conditions: Condition[];
  actions: Action[];
}

export interface Recipe extends RecipeDef {
  id: number;
  name: string;
  is_enabled: number;
  run_count: number;
  last_run_at: string | null;
  created_at: string;
}

export interface RecipeRun {
  id: number;
  recipe_id: number;
  status: "success" | "skipped" | "error" | "dry_run";
  detail: string;
  ran_at: string;
}

export interface BuddyEvent {
  type: TriggerType | string;
  payload: Record<string, unknown>;
  at: string;
}
