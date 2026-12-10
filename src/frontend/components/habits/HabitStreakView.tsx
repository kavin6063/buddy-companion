import type { HabitStats } from "@shared/types/habit";
import { cn, I, Icon, Muted, Tooltip } from "../ui";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];

/** Flame + last-7-days pixel dots + best-time hint. */
export function HabitStreakView({ s }: { s: HabitStats }) {
  const today = new Date().getDay();
  return (
    <div className="flex items-center gap-3">
      <Tooltip text={s.streak ? `${s.streak}-${s.habit.frequency === "weekly" ? "week" : "day"} streak · best ever ${s.habit.best_streak}` : `No streak yet · best ever ${s.habit.best_streak}`}>
        <div className={cn("text-sm", s.streak ? "opacity-100" : "opacity-40")} tabIndex={0}>
          <Icon as={I.streak} className="text-warn" /> <b className="font-comic text-xl font-normal">{s.streak}</b>
        </div>
      </Tooltip>
      <div className="flex gap-1" aria-label="Last 7 days">
        {s.last7.map((done, i) => (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <div className={cn("size-3 border-2", done ? "border-ink bg-brand" : "border-line bg-panel-2")} title={done ? "Done" : "Missed"} />
            <small className="text-[9px] text-muted">{DAYS[(today - 6 + i + 7) % 7]}</small>
          </div>
        ))}
      </div>
      {s.bestHour != null && <Muted className="text-[80%]">usually ~{String(s.bestHour).padStart(2, "0")}:00</Muted>}
    </div>
  );
}
