import type { ActionType } from "@shared/types/action";
import { cn, I, Icon, type LucideIcon } from "../ui";

export const TYPES: { value: ActionType; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "task", label: "Task", hint: "Something to finish", icon: I.check },
  { value: "reminder", label: "Reminder", hint: "Something to remember", icon: I.bell },
  { value: "alarm", label: "Alarm", hint: "Rings until you stop it", icon: I.alarm },
];

/** Three comic "panels" for the action type: the first choice in the form, since it decides which fields show. */
export function TypePicker({ value, onChange }: { value: ActionType; onChange: (t: ActionType) => void }) {
  return (
    <div role="radiogroup" aria-label="What is it?" className="grid grid-cols-3 gap-2">
      {TYPES.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(t.value)}
            className={cn(
              "flex items-center gap-2 rounded-[10px] border-2 px-3 py-2 text-left transition-[transform,background-color] duration-100 [animation-timing-function:steps(3)]",
              on ? "-translate-y-0.5 border-ink bg-brand text-white shadow-pop" : "border-line bg-bg text-fg hover:border-brand-2",
            )}
          >
            <Icon as={t.icon} className={cn("shrink-0 text-[18px]", on ? "text-white" : "text-brand-2")} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="font-comic text-[18px] tracking-[1px]">{t.label}</span>
              <span className={cn("truncate text-[11px] font-semibold", on ? "text-white/80" : "text-muted")}>{t.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
