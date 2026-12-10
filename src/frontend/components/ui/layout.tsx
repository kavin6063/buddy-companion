import type { HTMLAttributes } from "react";
import { cn } from "./cn";

type Div = HTMLAttributes<HTMLDivElement>;

/** Horizontal flex row that wraps (was .row). */
export const Row = ({ className, ...p }: Div) => <div className={cn("flex flex-wrap items-center gap-2", className)} {...p} />;
/** Vertical stack (was .col). */
export const Stack = ({ className, ...p }: Div) => <div className={cn("flex flex-col gap-4", className)} {...p} />;
/** Two-column form grid that collapses on narrow windows (was .grid2). */
export const FormGrid = ({ className, ...p }: Div) => <div className={cn("grid grid-cols-1 gap-x-4 gap-y-3.5 min-[820px]:grid-cols-2", className)} {...p} />;
/** Muted helper text (was .muted/.small). */
export const Muted = ({ className, ...p }: HTMLAttributes<HTMLSpanElement>) => <span className={cn("text-muted", className)} {...p} />;
