import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { I } from "./icons";

/** Modal dialog on the native <dialog> (focus trap, Esc to close, backdrop click closes). */
export function Dialog({ open, onClose, title, children, footer, className }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        "m-auto max-h-[90vh] w-[min(760px,calc(100vw-32px))] overflow-auto rounded-2xl border-2 border-ink bg-panel p-0 text-fg shadow-pop backdrop:bg-black/50",
        className,
      )}
    >
      {open && (
        <div className="flex flex-col gap-3.5 p-4">
          <div className="flex items-center gap-2">
            <h2 className="m-0 flex-1 font-comic text-[20px] tracking-[1px] text-brand">{title}</h2>
            <button type="button" aria-label="Close" className="grid size-8 place-items-center rounded-full border-2 border-transparent hover:border-line" onClick={onClose}>
              <Icon as={I.close} />
            </button>
          </div>
          {children}
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t-2 border-dashed border-line pt-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
