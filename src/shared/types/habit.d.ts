export type HabitFrequency = "daily" | "weekly";

export interface Habit {
  id: number;
  name: string;
  description: string;
  frequency: HabitFrequency;
  target: number; // completions per period
  streak: number;
  best_streak: number;
  is_archived: number;
  created_at: string;
}

export interface HabitLog {
  id: number;
  habit_id: number;
  logged_at: string;
}

export interface HabitStats {
  habit: Habit;
  doneThisPeriod: number;
  streak: number;
  bestHour: number | null;
  last7: boolean[]; // oldest -> newest
}

export type HabitInput = Partial<Omit<Habit, "id" | "created_at" | "streak" | "best_streak">> & { name: string };
