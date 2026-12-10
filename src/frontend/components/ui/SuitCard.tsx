import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { buttonStyles } from "./Button";
import { cn } from "./cn";

const suitCardStyles = cva("flex flex-col items-center gap-1 rounded-xl border-[3px] border-line bg-panel-2 px-3.5 pb-2 pt-2.5 shadow-none", {
  variants: {
    selected: { true: "border-brand shadow-pop", false: "" },
  },
  defaultVariants: { selected: false },
});

type SuitCardProps = VariantProps<typeof suitCardStyles> & ((ComponentProps<"div"> & { preview: true }) | (ComponentProps<"button"> & { preview?: false }));

/** Selectable avatar tile (was .suit-card). Renders a radio-style button; `preview` makes it a static div. */
export function SuitCard(props: SuitCardProps) {
  if (props.preview) {
    const { selected, preview: _preview, className, ...p } = props;
    return <div className={cn(suitCardStyles({ selected }), className)} {...p} />;
  }
  const { selected, preview: _preview, className, ...p } = props;
  return <button type="button" className={cn(buttonStyles(), suitCardStyles({ selected }), className)} {...p} />;
}
