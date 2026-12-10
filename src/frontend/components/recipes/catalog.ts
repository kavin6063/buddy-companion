// What the recipe editor offers: triggers with the payload fields they carry, actions with their
// parameters, condition operators and the starter templates. Labels and hints only — the Python
// backend validates and runs recipes.
import type { ActionType, Condition, RecipeDef, TriggerType } from "@shared/types/recipe";

export const TRIGGERS: { type: TriggerType; label: string; hint: string; fields: string[]; params?: { key: string; label: string }[] }[] = [
  { type: "task.created", label: "Task created", hint: "Runs whenever you add a task (from the dashboard, chat or another recipe)", fields: ["task.title", "task.priority", "task.tags"] },
  { type: "task.completed", label: "Task completed", hint: "Runs when you tick a task off", fields: ["task.title", "task.priority", "task.tags"] },
  { type: "task.overdue", label: "Task overdue", hint: "Runs once when a task passes its due time without being done", fields: ["task.title", "task.priority"] },
  { type: "habit.logged", label: "Habit logged", hint: "Runs every time you check in a habit", fields: ["habit.name", "streak"] },
  { type: "habit.streak_broken", label: "Habit streak at risk", hint: "Runs when a habit with a streak hasn't been logged yet this period", fields: ["habit.name", "streak"] },
  { type: "focus.started", label: "Focus session started", hint: "Runs when you start a focus timer", fields: ["minutes", "label"] },
  { type: "focus.ended", label: "Focus session ended", hint: "Runs when a focus timer finishes or you end it", fields: ["minutes", "label"] },
  { type: "git.pushed", label: "Git push", hint: "Runs when a git push finishes (needs the git hook: npm run git-hook:install)", fields: ["repo", "branch", "commits"] },
  { type: "time.daily", label: "Every day at…", hint: "Runs once a day at the time you set (24h, e.g. 09:00)", fields: ["hour"], params: [{ key: "time", label: "HH:MM" }] },
];

export const ACTIONS: { type: ActionType; label: string; hint: string; params: { key: string; label: string; placeholder?: string }[] }[] = [
  { type: "create_task", label: "Create task", hint: "Adds a task to your list, optionally due in N minutes", params: [{ key: "title", label: "Title", placeholder: "Review {{task.title}}" }, { key: "due_in_minutes", label: "Due in (min)", placeholder: "60" }] },
  { type: "notify", label: "Send notification", hint: "Shows a macOS notification", params: [{ key: "title", label: "Title" }, { key: "body", label: "Body" }] },
  { type: "open_url", label: "Open URL", hint: "Opens a web page in your browser", params: [{ key: "url", label: "URL", placeholder: "https://" }] },
  { type: "buddy_say", label: "Buddy says", hint: "Buddy pops up with a speech bubble", params: [{ key: "text", label: "Text", placeholder: "Nice work!" }] },
];

export const OPS: { op: Condition["op"]; label: string }[] = [
  { op: "eq", label: "is" },
  { op: "neq", label: "is not" },
  { op: "contains", label: "contains" },
  { op: "gt", label: ">" },
  { op: "gte", label: "≥" },
  { op: "lt", label: "<" },
  { op: "lte", label: "≤" },
];

export const RECIPE_TEMPLATES: { name: string; emoji: string; description: string; def: RecipeDef }[] = [
  {
    name: "Celebrate finished tasks",
    emoji: "🎉",
    description: "Buddy cheers every time you tick something off.",
    def: {
      trigger: { type: "task.completed" },
      conditions: [],
      actions: [{ type: "buddy_say", params: { text: "Nice! \"{{task.title}}\" is done 🎉" } }],
    },
  },
  {
    name: "Stretch after focus",
    emoji: "🧘",
    description: "A nudge to move when a focus session ends.",
    def: {
      trigger: { type: "focus.ended" },
      conditions: [],
      actions: [{ type: "notify", params: { title: "Focus done", body: "Stand up and stretch for 2 minutes." } }],
    },
  },
  {
    name: "Morning planning",
    emoji: "☀️",
    description: "At 09:00 every day, adds “Plan today's top 3”.",
    def: {
      trigger: { type: "time.daily", params: { time: "09:00" } },
      conditions: [],
      actions: [{ type: "create_task", params: { title: "Plan today's top 3", due_in_minutes: 30 } }],
    },
  },
];
