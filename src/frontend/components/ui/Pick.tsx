import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/** A bordered row that highlights when selected (model list, download suggestions; was .model/.suggest). */
const pickStyles = cva("flex items-center gap-2.5 rounded-lg border-2 border-line px-2.5 py-2", {
  variants: {
    selected: { true: "border-brand bg-[color-mix(in_srgb,var(--accent)_12%,var(--panel))]", false: "" },
    interactive: { true: "cursor-pointer", false: "" },
  },
  defaultVariants: { selected: false, interactive: false },
});

export const Pick = ({ selected, interactive, className, ...p }: HTMLAttributes<HTMLDivElement> & VariantProps<typeof pickStyles>) => (
  <div className={cn(pickStyles({ selected, interactive }), className)} {...p} />
);
export const PickLabel = ({ selected, className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement> & VariantProps<typeof pickStyles>) => (
  <label className={cn(pickStyles({ selected, interactive: true }), className)} {...p} />
);
