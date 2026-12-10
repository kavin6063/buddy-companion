import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

/**
 * The one way to show an icon: it follows the surrounding font size (`1em`), takes the text colour, and is
 * hidden from screen readers unless a `label` is given (for icon-only controls that have no other name).
 */
export function Icon({ as: Glyph, label, className, size = "1em" }: { as: LucideIcon; label?: string; className?: string; size?: number | string }) {
  return (
    <Glyph
      size={size}
      strokeWidth={2.4}
      className={cn("inline-block shrink-0 align-[-0.125em]", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

/** A chip / tab / button label: a small icon, then text. */
export const IconLabel = ({ icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <>
    <Icon as={icon} /> {children}
  </>
);
