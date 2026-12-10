import { cva } from "class-variance-authority";

/** Class recipe shared by <input>, <select> and <textarea> (use directly on native elements, or via Input/Select/Textarea). */
export const controlStyles = cva(
  "rounded-lg border-2 border-line bg-bg px-2.5 py-[7px] text-inherit outline-none focus:border-brand focus-visible:outline-none aria-[invalid=true]:border-warn",
);
