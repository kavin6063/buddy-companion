import type { ReactNode } from "react";

/** Labelled progress bar (was .progress). `pct` is 0-100. */
export function Progress({ pct, children }: { pct: number; children?: ReactNode }) {
  return (
    <div className="relative h-6 overflow-hidden rounded-md border-2 border-ink bg-panel-2">
      <div className="absolute inset-y-0 left-0 bg-brand transition-[width] duration-300" style={{ width: `${pct}%` }} />
      <span className="relative px-2 text-xs font-bold leading-5">{children}</span>
    </div>
  );
}
