import type { ReactNode } from "react";
import { cn } from "./cn";
import { Tooltip } from "./Tooltip";

/** Big-number tile with a tooltip (was .stat). Lay out in a grid whose tooltip anchors are `display: flex`. */
export function Stat({ value, label, hint, tone }: { value: ReactNode; label: string; hint: string; tone?: "warn" }) {
  return (
    <Tooltip text={hint}>
      <div
        className="flex flex-1 cursor-default flex-col rounded-card border-[3px] border-ink bg-panel px-3.5 py-3 shadow-pop-brand transition-transform duration-[80ms] hover:-translate-x-px hover:-translate-y-px"
        tabIndex={0}
      >
        <b className={cn("font-comic text-[38px] font-normal leading-none", tone === "warn" && "text-warn")}>{value}</b>
        <span className="text-xs font-bold uppercase tracking-[0.5px] text-muted">{label}</span>
      </div>
    </Tooltip>
  );
}
