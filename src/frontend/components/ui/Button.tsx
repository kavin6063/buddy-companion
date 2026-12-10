import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

/** The one button recipe: comic outline + pop shadow. Everything else (icon, chip, tab...) is a variant of it. */
export const buttonStyles = cva(
  "cursor-pointer border-2 border-ink bg-panel-2 text-inherit shadow-pop-sm transition-transform duration-[50ms] " +
    "hover:enabled:border-brand active:enabled:translate-x-[2px] active:enabled:translate-y-[2px] active:enabled:shadow-none " +
    "disabled:cursor-default disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "rounded-lg px-3 py-[7px]",
        primary: "rounded-lg bg-brand px-3.5 py-[5px] font-comic text-base tracking-[1px] text-white",
        ghost: "rounded-lg border-line bg-transparent px-3 py-[7px] shadow-none",
        icon: "rounded-md border-0 bg-transparent px-1.5 py-1 opacity-80 shadow-none hover:enabled:bg-panel-2 hover:enabled:opacity-100",
        danger: "rounded-md border-0 bg-warn px-2 py-1 text-xs font-extrabold text-white opacity-100 shadow-none",
        bare: "border-0 bg-transparent p-0 shadow-none",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

type Props = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>;

export function Button({ variant, className, type = "button", ...rest }: Props) {
  return <button type={type} className={cn(buttonStyles({ variant }), className)} {...rest} />;
}
