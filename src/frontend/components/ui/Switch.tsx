import { cn } from "./cn";

/** On/off toggle (was .switch). `label` is the accessible name. */
export function Switch({ checked, onChange, label, disabled, className }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean; className?: string }) {
  return (
    <label className={cn("relative h-[22px] w-10 shrink-0", className)}>
      <input type="checkbox" className="peer absolute size-0 opacity-0" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="absolute inset-0 cursor-pointer rounded-full border-2 border-ink bg-panel-2 transition-all duration-150 before:absolute before:left-0.5 before:top-0.5 before:size-3.5 before:rounded-full before:bg-white before:transition-transform before:duration-150 before:content-[''] peer-checked:bg-brand peer-checked:before:translate-x-[18px] peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-2"
      />
    </label>
  );
}
