import { cva } from "class-variance-authority";
import type { HTMLAttributes, InputHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlStyles } from "./controlStyles";
import { grow } from "./grow";

/** Row holding a big title input and its Add/Save/Cancel buttons (was .title-row). */
export const TitleRow = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn("flex items-stretch gap-2", className)} {...p} />;

const titleInput = cva(grow, { variants: { size: { default: "px-3.5 py-2.5 text-[17px] font-semibold", compact: "px-3 py-2 text-[15px] font-semibold" } }, defaultVariants: { size: "default" } });

/** Large name/title field; set aria-invalid for the error border (was .title-input). */
export const TitleInput = ({ compact, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { compact?: boolean }) => (
  <input className={cn(controlStyles(), titleInput({ size: compact ? "compact" : "default" }), className)} {...p} />
);
