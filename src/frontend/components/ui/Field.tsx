import { cloneElement, isValidElement, useId, type ReactNode } from "react";
import { cn } from "./cn";
import { HelpTip } from "./Tooltip";

interface Props {
  label: ReactNode;
  /** Explanation shown in a "?" tooltip next to the label. */
  help?: ReactNode;
  /** Short muted line under the control. */
  hint?: ReactNode;
  error?: string | null;
  /** The control. A single element gets an id wired to the label; a chip group etc. is labelled as a group. */
  children: ReactNode;
  className?: string;
}

/** Props Field sets on a single native control. */
interface ControlProps {
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

/** Labelled form field: label + optional help tooltip, the control, then a hint or an error. */
export function Field({ label, help, hint, error, children, className }: Props) {
  const id = useId();
  const labelId = `${id}-label`;
  const msgId = `${id}-msg`;
  const el = isValidElement<ControlProps>(children) && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type) ? children : null;
  const single = el !== null;
  const control = el
    ? cloneElement(el, {
        id: el.props.id ?? id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": hint || error ? msgId : undefined,
      })
    : children;
  return (
    <div className={cn("flex flex-col gap-[5px]", error && "[&_input]:border-warn [&_textarea]:border-warn", className)} role={single ? undefined : "group"} aria-labelledby={single ? undefined : labelId}>
      <div className="flex items-center gap-1.5">
        <label className="text-xs font-bold uppercase tracking-[0.5px] text-muted" id={labelId} htmlFor={el ? (el.props.id ?? id) : undefined}>
          {label}
        </label>
        {help && <HelpTip text={help} />}
      </div>
      {control}
      {error ? (
        <div id={msgId} className="text-xs font-bold text-warn" role="alert">
          {error}
        </div>
      ) : hint ? (
        <div id={msgId} className="text-xs text-muted">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
