import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes, LiHTMLAttributes } from "react";
import { cn } from "./cn";

/** Vertical stack of rows (was .list). */
export const List = ({ className, ...p }: HTMLAttributes<HTMLUListElement>) => <ul className={cn("m-0 flex list-none flex-col gap-2 p-0", className)} {...p} />;

// the left bar keeps its colour on hover (hover:border-brand would otherwise repaint it)
const itemStyles = cva("group flex items-center gap-2.5 rounded-[10px] border-2 border-ink bg-panel px-3 py-[9px] hover:border-brand", {
  variants: {
    bar: {
      none: "",
      line: "border-l-[6px] border-l-line hover:border-l-line",
      high: "border-l-[6px] border-l-[color:var(--red)] hover:border-l-[color:var(--red)]",
      low: "border-l-[6px] border-l-transparent hover:border-l-transparent",
      water: "border-l-[6px] border-l-water hover:border-l-water",
    },
    compact: { true: "px-2.5 py-1.5", false: "" },
  },
  defaultVariants: { bar: "none", compact: false },
});

/** One list row (was .item); `bar` draws the coloured left edge used for priority / water tasks. */
export const ListItem = ({ bar, compact, className, ...p }: LiHTMLAttributes<HTMLLIElement> & VariantProps<typeof itemStyles>) => (
  <li className={cn(itemStyles({ bar, compact }), className)} {...p} />
);

export const ItemTitle = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn("font-bold", className)} {...p} />;

export const ItemMeta = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn("mt-0.5 flex flex-wrap items-center gap-2 text-xs", className)} {...p} />;

/** Per-row buttons that fade in when the row is hovered or focused; place inside a ListItem. */
export const RowActions = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-center gap-0.5 opacity-35 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover:opacity-100", className)} {...p} />
);
