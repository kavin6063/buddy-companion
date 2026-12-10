// Habits over HTTP — the Python backend keeps the streaks and tells recipes about each check-in.
import { z } from "zod";
import type { Habit, HabitInput, HabitStats } from "@shared/types/habit";
import { req } from "@lib/net/sidecar";

const HabitSchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string(),
  frequency: z.enum(["daily", "weekly"]),
  target: z.number(),
  streak: z.number(),
  best_streak: z.number(),
  is_archived: z.number(),
  created_at: z.string(),
});
const StatsSchema = z.object({ habit: HabitSchema, doneThisPeriod: z.number(), streak: z.number(), bestHour: z.number().nullable(), last7: z.array(z.boolean()) });

export const allHabitStats = async (): Promise<HabitStats[]> => z.array(StatsSchema).parse(await req<unknown>("GET", "/habits"));
export const createHabit = async (h: HabitInput): Promise<Habit> => HabitSchema.parse(await req<unknown>("POST", "/habits", h));
export const updateHabit = async (id: number, patch: Partial<HabitInput>): Promise<Habit> => HabitSchema.parse(await req<unknown>("PATCH", `/habits/${id}`, patch));
export const deleteHabit = (id: number): Promise<void> => req("DELETE", `/habits/${id}`);
/** One check-in; the answer is the habit's updated stats. */
export const logHabit = async (id: number): Promise<HabitStats> => StatsSchema.parse(await req<unknown>("POST", `/habits/${id}/log`));
export const undoLastLog = (id: number): Promise<void> => req("POST", `/habits/${id}/undo`);
export const findHabitByName = async (name: string): Promise<Habit | null> => HabitSchema.nullable().parse(await req<unknown>("GET", `/habits/find?name=${encodeURIComponent(name)}`));

/** Habits with a live streak that aren't done yet this period — candidates for a nudge. */
export const atRiskHabits = async (): Promise<HabitStats[]> => (await allHabitStats()).filter((s) => s.streak > 0 && s.doneThisPeriod < s.habit.target);
