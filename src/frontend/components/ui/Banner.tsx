import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const bannerStyles = cva("flex items-center gap-2.5 rounded-lg border-2 border-ink px-3 py-2 text-[13px] font-bold", {
  variants: { tone: { violet: "border-violet bg-violet/18", water: "justify-between border-water bg-water/16" } },
  defaultVariants: { tone: "violet" },
});

/** Tinted notice strip inside a form (was .banner + .tpl-banner/.water-banner). */
export const Banner = ({ tone, className, ...p }: HTMLAttributes<HTMLDivElement> & VariantProps<typeof bannerStyles>) => <div className={cn(bannerStyles({ tone }), className)} {...p} />;
