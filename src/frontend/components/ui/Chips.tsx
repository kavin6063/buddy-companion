import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Chip, ChipCount } from "./Chip";
import { cn } from "./cn";
import { Tooltip } from "./Tooltip";

export interface ChipOption<T> {
  value: T;
  label: ReactNode;
  /** Tooltip text. */
  hint?: string;
  /** Small number badge (e.g. tasks in a filter). */
  count?: number;
  disabled?: boolean;
}

interface Props<T> {
  options: ChipOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Accessible name for the group. */
  label: string;
  variant?: "chips" | "segmented";
  className?: string;
}

/** Single-choice chip row (radio semantics, ←/→ to move). `variant="segmented"` renders the tab-strip look. */
export function Chips<T>({ options, value, onChange, label, variant = "chips", className }: Props<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = options.findIndex((o) => Object.is(o.value, value));

  const onKey = (e: KeyboardEvent, i: number) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    for (let step = 1; step <= options.length; step++) {
      const j = (i + dir * step + options.length) % options.length;
      if (!options[j].disabled) {
        onChange(options[j].value);
        refs.current[j]?.focus();
        break;
      }
    }
  };

  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-wrap gap-1.5", variant === "segmented" && "w-fit gap-0.5 rounded-[10px] border-2 border-ink bg-panel p-1", className)}>
      {options.map((o, i) => {
        const on = i === current;
        const btn = (
          <Chip
            key={String(o.value)}
            ref={(el) => void (refs.current[i] = el)}
            look={variant === "segmented" ? "segmented" : "chip"}
            on={on}
            role="radio"
            aria-checked={on}
            tabIndex={on || (current < 0 && i === 0) ? 0 : -1}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.label}
            {o.count != null && <ChipCount on={on}>{o.count}</ChipCount>}
          </Chip>
        );
        return o.hint ? (
          <Tooltip key={String(o.value)} text={o.hint}>
            {btn}
          </Tooltip>
        ) : (
          btn
        );
      })}
    </div>
  );
}

export function Segmented<T>(props: Omit<Props<T>, "variant">) {
  return <Chips {...props} variant="segmented" />;
}
