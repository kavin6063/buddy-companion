import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const sectionTitle = cva("m-0 mt-1 flex items-center gap-2 font-comic text-[17px] font-normal tracking-[1.5px]", {
  variants: { tone: { muted: "text-muted", warn: "text-warn" } },
  defaultVariants: { tone: "muted" },
});

/** Small comic heading above a group of rows (was .section-title). */
export const SectionTitle = ({ tone, className, ...p }: HTMLAttributes<HTMLHeadingElement> & VariantProps<typeof sectionTitle>) => (
  <h4 className={cn(sectionTitle({ tone }), className)} {...p} />
);

/** Little number badge, e.g. the count next to a group title (was .ui-count when used outside chips). */
export const CountBadge = ({ className, ...p }: HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn("min-w-[18px] rounded-full bg-panel-2 px-[5px] text-center font-[system-ui] text-[11px] font-extrabold leading-4 text-fg", className)} {...p} />
);

/** Inline validation message under a control (standalone version of Field's error line). */
export const FieldError = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div role="alert" className={cn("text-xs font-bold text-warn", className)} {...p} />;

/** Layered comic drop-shadow used by big titles. */
export const comicShadow = "[text-shadow:3px_3px_0_var(--accent),5px_5px_0_var(--ink)]";
