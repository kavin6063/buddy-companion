import { cn } from "./cn";
import { Icon } from "./Icon";
import { I } from "./icons";
import { Tooltip } from "./Tooltip";

/** The small play button that turns a task's reminder into a "buddy visit" (the buddy shows up holding its emoji). */
export function ActionToggle({ on, onChange, disabled, className }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; className?: string }) {
  return (
    <Tooltip text={on ? "Buddy visit on: buddy drops by holding your emoji when it's time" : "Have buddy drop by holding an emoji when it's time"}>
      <button
        type="button"
        aria-pressed={on}
        aria-label="Buddy visit"
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          className,
          "inline-flex items-center gap-1.5 rounded-full border-2 border-ink px-2.5 py-[3px] text-[12.5px] font-bold transition-colors disabled:opacity-50",
          on ? "bg-brand text-white shadow-pop-sm" : "bg-panel-2 text-fg hover:border-brand-2",
        )}
      >
        <span className={cn("grid size-5 place-items-center rounded-full", on ? "bg-white text-brand" : "bg-ink text-white")}>
          <Icon as={I.play} size={11} className="translate-x-[1px] fill-current" />
        </span>
        Buddy visit
      </button>
    </Tooltip>
  );
}
