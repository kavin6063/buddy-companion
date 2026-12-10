import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "./cn";

interface BubbleProps extends HTMLAttributes<HTMLDivElement> {
  /** Comic speech tail: "bottom" points down at the buddy, "top" points up (bubble sits below the buddy). Omit for no tail. */
  tail?: "bottom" | "top";
}

const TAIL_BASE =
  "after:absolute after:left-1/2 after:h-[14px] after:w-[18px] after:-translate-x-1/2 after:border-ink after:bg-balloon after:content-['']";
const TAILS = {
  bottom: `${TAIL_BASE} after:-bottom-[14px] after:rounded-br-[4px] after:border-r-[3px] after:border-b-[3px] after:-skew-x-30`,
  top: `${TAIL_BASE} after:-top-[14px] after:rounded-tr-[4px] after:border-t-[3px] after:border-r-[3px] after:skew-x-30`,
};

/** The comic balloon shared by the speech bubble and the chat window. Position it with `style` (it is absolutely placed). */
export const Bubble = forwardRef<HTMLDivElement, BubbleProps>(function Bubble({ tail, className, ...p }, ref) {
  return (
    <div
      ref={ref}
      className={cn(
        "absolute animate-pop rounded-[14px] border-[3px] border-ink bg-balloon text-balloon-fg shadow-pop-brand",
        tail && TAILS[tail],
        className,
      )}
      {...p}
    />
  );
});
