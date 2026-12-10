import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export const cardStyles = cva("flex flex-col gap-2.5 rounded-card border-[3px] border-ink bg-panel px-4 py-3.5 shadow-pop-brand", {
  variants: {
    tone: {
      default: "",
      violet: "shadow-[4px_4px_0_var(--color-violet)]",
      water: "shadow-[4px_4px_0_var(--color-water)]",
    },
    webbed: { true: "bg-[image:var(--web)] bg-[length:420px] bg-[position:right_-120px_top_-140px] bg-no-repeat", false: "" },
  },
  defaultVariants: { tone: "default", webbed: false },
});

export function Card({ tone, webbed, className, ...p }: HTMLAttributes<HTMLElement> & VariantProps<typeof cardStyles>) {
  return <section className={cn(cardStyles({ tone, webbed }), className)} {...p} />;
}

/** Comic card heading. */
export const CardTitle = ({ className, ...p }: HTMLAttributes<HTMLHeadingElement>) => (
  <h3 className={cn("m-0 flex items-center gap-2 font-comic text-[21px] font-normal tracking-[1px]", className)} {...p} />
);
