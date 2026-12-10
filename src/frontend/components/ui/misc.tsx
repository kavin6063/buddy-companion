// Small shared pieces: empty state, two-step delete, disclosure, stepper, inline flash message.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Minus } from "lucide-react";
import { PixelCanvas } from "../character/PixelCanvas";
import type { AnimName } from "../character/SpriteAnimations";
import { useSuit } from "../../services/storage";
import { Button } from "./Button";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { I } from "./icons";
import { Tooltip } from "./Tooltip";

/** Dashed web card with the pixel buddy, a title, a line of help and an optional action. */
export function EmptyState({ anim = "hang_sleep", title, children, action }: { anim?: AnimName; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const suit = useSuit();
  return (
    <div className="flex items-center justify-center gap-3.5 rounded-card border-[3px] border-dashed border-line bg-[image:var(--web)] bg-[length:360px] bg-[position:right_-60px_top_-60px] bg-no-repeat px-[22px] py-[18px] text-left">
      <span className="shrink-0 leading-none">
        <PixelCanvas anim={anim} scale={1.5} suit={suit} />
      </span>
      <div>
        <div className="font-comic text-[22px] tracking-[1px]">{title}</div>
        {children && <div className="text-xs text-muted">{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

/** Icon button that asks "Sure?" on the first click and only acts on the second (within 3 s). */
export function ConfirmButton({ onConfirm, label = <Icon as={I.delete} />, confirmLabel = "Delete?", tip = "Delete" }: { onConfirm: () => void; label?: ReactNode; confirmLabel?: ReactNode; tip?: string }) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <Tooltip text={armed ? "Click again to confirm" : tip}>
      <Button
        variant={armed ? "danger" : "icon"}
        aria-label={armed ? `Confirm: ${tip}` : tip}
        onClick={() => {
          if (armed) {
            setArmed(false);
            onConfirm();
            return;
          }
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 3000);
        }}
      >
        {armed ? confirmLabel : label}
      </Button>
    </Tooltip>
  );
}

const readFlag = (key: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};

/** "More options" expander; remembers open/closed per `storageKey`. */
export function Disclosure({ summary, children, storageKey, defaultOpen = false }: { summary: ReactNode; children: ReactNode; storageKey?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(() => (storageKey ? readFlag(storageKey, defaultOpen) : defaultOpen));
  const id = useId();
  const toggle = () => {
    setOpen((o) => {
      try {
        if (storageKey) localStorage.setItem(storageKey, o ? "0" : "1");
      } catch {
        /* storage unavailable */
      }
      return !o;
    });
  };
  return (
    <div>
      <Button variant="bare" className="inline-flex items-center gap-2 px-0.5 py-1 text-[13px] font-bold text-muted hover:enabled:text-fg" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <Icon as={I.chevronRight} className={cn("transition-transform duration-[120ms]", open && "rotate-90")} />
        {summary}
      </Button>
      <div id={id} hidden={!open} className="pt-2">
        {children}
      </div>
    </div>
  );
}

/** − n + number input. */
export function Stepper({ value, onChange, min = 1, max = 99, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  return (
    <div className="flex w-fit items-stretch overflow-hidden rounded-lg border-2 border-line" role="group" aria-label={label}>
      <Button className="rounded-none border-0 px-3 py-1 font-extrabold shadow-none" aria-label="Fewer" disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>
        <Icon as={Minus} />
      </Button>
      <input
        className="w-12 appearance-none border-0 bg-bg p-1 text-center outline-none [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value) || min))}
      />
      <Button className="rounded-none border-0 px-3 py-1 font-extrabold shadow-none" aria-label="More" disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        <Icon as={I.plus} />
      </Button>
    </div>
  );
}

/** A message that disappears by itself, e.g. "Added ✓". */
export function useFlash(ms = 2500): [string | null, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const flash = (m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), ms);
  };
  return [msg, flash];
}

export function Flash({ msg }: { msg: string | null }) {
  return (
    <div className={cn("min-h-[1em] self-start text-[12.5px] font-bold text-good opacity-0 transition-[opacity,transform] duration-200 -translate-y-1", msg && "translate-y-0 opacity-100")} role="status" aria-live="polite">
      {msg}
    </div>
  );
}

/** Icon-only button with a tooltip and a matching accessible name. */
export function IconButton({ tip, onClick, children, className }: { tip: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <Tooltip text={tip}>
      <Button variant="icon" className={className} aria-label={tip} onClick={onClick}>
        {children}
      </Button>
    </Tooltip>
  );
}
