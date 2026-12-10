import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const tagStyles = cva("inline-flex items-center gap-[3px] rounded-full border border-line bg-panel-2 px-2 text-[11.5px] font-semibold", {
  variants: { tone: { default: "", ok: "border-good text-good", bad: "border-warn text-warn", water: "border-water text-water" } },
  defaultVariants: { tone: "default" },
});

/** Small pill for tags, meta info and status (was .tag/.meta-chip/.pill). */
export const Tag = ({ tone, className, ...p }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof tagStyles>) => (
  <span className={cn(tagStyles({ tone }), className)} {...p} />
);
