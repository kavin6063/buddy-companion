import type { HTMLAttributes } from "react";
import { cn } from "./cn";
import { comicShadow } from "./typography";

/** Dashboard page column (was .page). */
export const Page = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("mx-auto flex max-w-[980px] flex-col gap-4 px-7 pb-10", className)} {...p} />
);

/** Page header row with the comic title (was .page-head). */
export function PageHead({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className={cn("m-0 font-comic text-4xl font-normal tracking-[1.5px]", comicShadow)}>{title}</h2>
      {children}
    </div>
  );
}
