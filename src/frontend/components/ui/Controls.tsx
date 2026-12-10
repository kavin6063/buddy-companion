import type { ComponentProps } from "react";
import { cn } from "./cn";
import { controlStyles } from "./controlStyles";

// ComponentProps (not *HTMLAttributes) so `ref` passes through as a regular prop in React 19.
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(controlStyles(), className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(controlStyles(), className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(controlStyles(), className)} {...p} />;
