// Recipes, focus sessions and webview-originated bus events over HTTP — the Python backend
// runs the recipe engine and owns these tables; these are the calls the UI makes.
import { z } from "zod";
import type { Recipe, RecipeDef, RecipeRun } from "@shared/types/recipe";
import { req } from "@lib/net/sidecar";

const scalar = z.union([z.string(), z.number()]);
const TriggerType = z.enum(["task.created", "task.completed", "task.overdue", "habit.logged", "habit.streak_broken", "focus.started", "focus.ended", "time.daily", "git.pushed"]);
const RecipeDefSchema = z.object({
  trigger: z.object({ type: TriggerType, params: z.record(z.string(), scalar).optional() }),
  conditions: z.array(z.object({ field: z.string(), op: z.enum(["eq", "neq", "contains", "gt", "lt", "gte", "lte"]), value: scalar })),
  actions: z.array(z.object({ type: z.enum(["create_task", "notify", "open_url", "buddy_say"]), params: z.record(z.string(), scalar) })),
});
const RecipeSchema = RecipeDefSchema.extend({
  id: z.number(),
  name: z.string(),
  is_enabled: z.number(),
  run_count: z.number(),
  last_run_at: z.string().nullable(),
  created_at: z.string(),
});
const RunSchema = z.object({ id: z.number(), recipe_id: z.number(), status: z.enum(["success", "skipped", "error", "dry_run"]), detail: z.string(), ran_at: z.string() });
const RunResultSchema = z.object({ state: z.enum(["skipped", "success", "error", "dry_run"]), steps: z.array(z.string()), error: z.string().optional() });
export type RunResult = z.infer<typeof RunResultSchema>;

/** A stored recipe the schema no longer accepts (an old or hand-edited row) is left out with a warning. */
function readRecipes(raw: unknown): Recipe[] {
  return z
    .array(z.unknown())
    .parse(raw)
    .flatMap((r) => {
      const v = RecipeSchema.safeParse(r);
      if (!v.success) console.warn("skipping a recipe the editor can't read", r, v.error.message);
      return v.success ? [v.data] : [];
    });
}

export const recipes = {
  list: async (): Promise<Recipe[]> => readRecipes(await req<unknown>("GET", "/recipes")),
  runs: async (recipeId: number, limit = 20): Promise<RecipeRun[]> => z.array(RunSchema).parse(await req<unknown>("GET", `/recipes/runs?recipe_id=${recipeId}&limit=${limit}`)),
  /** The definition normalised by the backend; throws with every problem listed when it doesn't fit. */
  validate: async (def: unknown): Promise<RecipeDef> => RecipeDefSchema.parse(await req<unknown>("POST", "/recipes/validate", { def })),
  /** A dry run (nothing happens) or a live one, against a sample event payload. */
  test: async (def: RecipeDef, payload: Record<string, unknown>, live: boolean): Promise<RunResult> => RunResultSchema.parse(await req<unknown>("POST", "/recipes/test", { def, payload, live })),
  create: (name: string, def: RecipeDef): Promise<unknown> => req("POST", "/recipes", { name, def }),
  update: (id: number, name: string, def: RecipeDef): Promise<unknown> => req("PUT", `/recipes/${id}`, { name, def }),
  setEnabled: (id: number, enabled: boolean): Promise<void> => req("POST", `/recipes/${id}/enabled`, { enabled }),
  remove: (id: number): Promise<void> => req("DELETE", `/recipes/${id}`),
};

const FocusSchema = z.object({ id: z.number(), started_at: z.string(), ends_at: z.string(), ended_at: z.string().nullable(), label: z.string() }).nullable();
export type FocusSession = NonNullable<z.infer<typeof FocusSchema>>;

export const focus = {
  active: async (): Promise<FocusSession | null> => FocusSchema.parse(await req<unknown>("GET", "/focus")),
  /** Starts a session (ending any running one); `focus.started` goes out on the bus. */
  start: async (minutes = 25, label = ""): Promise<FocusSession | null> => FocusSchema.parse(await req<unknown>("POST", "/focus/start", { minutes, label })),
  /** Ends the running session, or null when there was none. */
  end: async (): Promise<FocusSession | null> => FocusSchema.parse(await req<unknown>("POST", "/focus/end")),
};
