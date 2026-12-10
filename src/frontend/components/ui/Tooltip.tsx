import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";
import { cn } from "./cn";

interface Props {
  text: ReactNode;
  children: ReactElement<Record<string, unknown>>;
  /** Preferred side; flips automatically when there's no room. */
  side?: "top" | "bottom";
  delay?: number;
  /** Extra classes for the wrapper span (it is inline-flex by default). */
  anchorClassName?: string;
}

/**
 * Comic-balloon tooltip on hover or keyboard focus. Rendered in a fixed-position portal so cards and the
 * scrolling page never clip it. The trigger gets aria-describedby while it's open.
 */
export function Tooltip({ text, children, side = "top", delay = 300, anchorClassName }: Props) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
    setPos(null);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const below = side === "bottom" ? a.bottom + t.height + 12 < window.innerHeight : a.top - t.height - 12 < 0;
    const left = Math.max(8, Math.min(window.innerWidth - t.width - 8, a.left + a.width / 2 - t.width / 2));
    setPos({ left, top: below ? a.bottom + 10 : a.top - t.height - 10, below });
  }, [open, side, text]);

  if (!text) return children;
  return (
    <span ref={anchor} className={cn("tip-anchor inline-flex", anchorClassName)} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={(e) => e.key === "Escape" && hide()}>
      {cloneElement(children, open ? { "aria-describedby": id } : {})}
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className={cn(
              "pointer-events-none fixed z-[1000] max-w-[260px] animate-[pop_0.12s_steps(3)] rounded-[10px] border-2 border-ink bg-balloon px-2.5 py-[7px] text-[12.5px] font-semibold leading-[1.35] text-balloon-fg shadow-[3px_3px_0_var(--color-brand)]",
              "after:absolute after:left-[calc(50%-6px)] after:size-2.5 after:border-b-2 after:border-r-2 after:border-ink after:bg-balloon after:content-['']",
              pos?.below ? "after:-top-[7px] after:bottom-auto after:rotate-[225deg]" : "after:-bottom-2 after:rotate-45",
            )}
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** A small "?" bubble that explains the field next to it. */
export function HelpTip({ text }: { text: ReactNode }) {
  return (
    <Tooltip text={text}>
      <Button aria-label="More info" className="size-[18px] rounded-full border-line p-0 text-[11px] font-extrabold leading-none text-muted shadow-none hover:enabled:text-fg">
        ?
      </Button>
    </Tooltip>
  );
}
