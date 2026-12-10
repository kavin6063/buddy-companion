import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/** Inline code (was the global `code` rule). */
export const Code = ({ className, ...p }: HTMLAttributes<HTMLElement>) => <code className={cn("rounded bg-panel-2 px-[5px] py-px text-xs", className)} {...p} />;

/** Validation / failure message (was .error). */
export const ErrorText = ({ className, ...p }: HTMLAttributes<HTMLParagraphElement>) => <p className={cn("m-0 text-[13px] text-warn", className)} {...p} />;
