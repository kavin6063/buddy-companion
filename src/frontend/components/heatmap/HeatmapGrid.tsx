import { useRef, useState, type ReactNode } from "react";
import { WEEKDAY_LABELS } from "@lib/developer/heatmap";
import { format } from "date-fns";
import { parseDayKey, type CalendarGrid } from "@lib/heatmap/grid";
import { cn, Muted } from "../ui";

const CELL = 13; // px; the weekday labels line up with the rows because the cells are a fixed size
const GAP = 3;

// Level 0 is an empty panel; 1-4 mix the accent into the panel (the same trick as Pick.tsx), so the ramp follows the suit.
export const LEVEL_CLASS = [
  "border-line bg-panel-2",
  "border-transparent bg-[color-mix(in_srgb,var(--accent)_30%,var(--panel-2))]",
  "border-transparent bg-[color-mix(in_srgb,var(--accent)_50%,var(--panel-2))]",
  "border-transparent bg-[color-mix(in_srgb,var(--accent)_75%,var(--panel-2))]",
  "border-transparent bg-brand",
] as const;

/** What every heatmap cell has; the rest is the caller's. */
export interface HeatmapCell {
  day: string;
  /** 0 (empty) to 4 (brightest). */
  level: number;
  today: boolean;
}

interface Props<C extends HeatmapCell> {
  grid: CalendarGrid<C>;
  /** The cell's accessible label ("Tue, 19 Nov: 12 new words"). */
  label: (c: C) => string;
  /** The hover balloon's second line. */
  detail: (c: C) => ReactNode;
  /** Under the grid on the left ("Tracking since …"). */
  note?: ReactNode;
}

/** The year grid (weeks as columns, Sunday on top) with month and weekday labels, a hover balloon and the Less/More legend. */
export function HeatmapGrid<C extends HeatmapCell>({ grid, label, detail, note }: Props<C>) {
  const [hover, setHover] = useState<{ cell: C; x: number; y: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const weeks = grid.columns.length;

  const show = (cell: C, el: HTMLElement) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const r = el.getBoundingClientRect();
    // the balloon sits above the cell; keep it inside the card at the left and right edges
    const x = Math.min(Math.max(r.left - box.left + r.width / 2, 90), box.width - 90);
    setHover({ cell, x, y: r.top - box.top });
  };

  return (
    <>
      <div ref={frame} className="relative">
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-2">
            <div className="grid shrink-0 pt-[18px] text-[10px] text-muted" style={{ gridTemplateRows: `repeat(7, ${CELL}px)`, rowGap: GAP }} aria-hidden>
              {WEEKDAY_LABELS.map((l, i) => (
                <span key={i} className="leading-[13px]">
                  {l}
                </span>
              ))}
            </div>
            <div>
              <div className="relative h-[15px] text-[10px] text-muted" aria-hidden>
                {grid.months.map((m) => (
                  <span key={`${m.column}-${m.label}`} className="absolute" style={{ left: m.column * (CELL + GAP) }}>
                    {m.label}
                  </span>
                ))}
              </div>
              <div
                className="mt-[3px] grid grid-flow-col"
                style={{ gridTemplateColumns: `repeat(${weeks}, ${CELL}px)`, gridTemplateRows: `repeat(7, ${CELL}px)`, gap: GAP }}
                onMouseLeave={() => setHover(null)}
              >
                {grid.columns.flat().map((c, i) =>
                  c ? (
                    <div
                      key={c.day}
                      role="img"
                      aria-label={label(c)}
                      className={cn("rounded-[3px] border", LEVEL_CLASS[c.level], c.today && "ring-2 ring-fg ring-offset-1 ring-offset-panel")}
                      style={{ width: CELL, height: CELL }}
                      onMouseEnter={(e) => show(c, e.currentTarget)}
                    />
                  ) : (
                    <div key={`empty-${i}`} aria-hidden />
                  ),
                )}
              </div>
            </div>
          </div>
        </div>
        {hover && (
          <div
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border-2 border-ink bg-panel px-2.5 py-1.5 text-xs shadow-pop-sm"
            style={{ left: hover.x, top: hover.y - 6 }}
            role="tooltip"
          >
            <b className="font-comic text-sm font-normal tracking-wide">{format(parseDayKey(hover.cell.day), "EEE, d MMM")}</b>
            <div className="text-muted">{detail(hover.cell)}</div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <Muted>{note}</Muted>
        <span className="inline-flex items-center gap-1" aria-hidden>
          Less
          {LEVEL_CLASS.map((c, i) => (
            <span key={i} className={cn("size-[11px] rounded-[3px] border", c)} />
          ))}
          More
        </span>
      </div>
    </>
  );
}
