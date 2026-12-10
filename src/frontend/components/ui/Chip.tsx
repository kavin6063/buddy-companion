import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { buttonStyles } from "./Button";
import { cn } from "./cn";

/** Pill toggle used by Chips / Segmented and the settings section nav (was .ui-chip). */
export const chipStyles = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-[13px] shadow-none hover:enabled:border-brand-2",
  {
    variants: {
      look: {
        chip: "rounded-full border-line bg-bg px-3 py-[5px]",
        segmented: "rounded-[7px] border-0 bg-transparent px-3 py-[5px]",
      },
      on: { true: "", false: "" },
    },
    compoundVariants: [
      { look: "chip", on: true, class: "border-ink bg-brand text-white shadow-pop-sm" },
      { look: "segmented", on: true, class: "bg-brand text-white" },
    ],
    defaultVariants: { look: "chip", on: false },
  },
);

type Props = Omit<ComponentProps<"button">, "ref"> & { ref?: React.Ref<HTMLButtonElement> } & VariantProps<typeof chipStyles>;

export function Chip({ look, on, className, type = "button", ...p }: Props) {
  return <button type={type} className={cn(buttonStyles(), chipStyles({ look, on: !!on }), className)} {...p} />;
}

/** Number badge inside a chip (was .ui-count). */
export const ChipCount = ({ on, children }: { on?: boolean; children: React.ReactNode }) => (
  <span className={cn("min-w-[18px] rounded-full px-[5px] text-center text-[11px] font-extrabold leading-4", on ? "bg-black/30 text-white" : "bg-panel-2 text-fg")}>{children}</span>
);
