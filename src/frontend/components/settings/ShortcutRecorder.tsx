import { useEffect, useState } from "react";
import { comboFromEvent, comboKeys, normalizeCombo, SHORTCUTS, usedBy, validateCombo, type ShortcutDef, type ShortcutId, type ShortcutMap } from "@shared/shortcuts";
import { IS_MAC } from "../../services/platform";
import { Button, cn } from "../ui";

export { IS_MAC };

/** The keys of a combo as little key caps. */
export function Keycaps({ combo, className }: { combo: string; className?: string }) {
  const keys = comboKeys(combo, IS_MAC);
  if (!keys.length) return <span className="text-xs text-muted">Not set</span>;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((k, i) => (
        <kbd key={i} className="min-w-[24px] rounded-md border-2 border-ink bg-panel-2 px-1.5 py-0.5 text-center font-sans text-[12px] font-bold leading-4 shadow-[1px_1px_0_var(--ink)]">
          {k}
        </kbd>
      ))}
    </span>
  );
}

interface Props {
  def: ShortcutDef;
  /** Current combo ("" = not set). */
  value: string;
  /** Everything as it is now, to spot clashes. */
  all: ShortcutMap;
  /** Save a combo, optionally clearing another shortcut that used it. */
  onChange: (combo: string, clear?: ShortcutId) => void;
}

/** One shortcut row: name, keys, and Change / Clear / Reset. "Change" waits for the next key combination. */
export function ShortcutRow({ def, value, all, onChange }: Props) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A combo that is already used elsewhere, waiting for "Use it anyway". */
  const [clash, setClash] = useState<{ combo: string; other: ShortcutId } | null>(null);
  const isDefault = normalizeCombo(value) === normalizeCombo(def.default);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === "Escape") {
        setRecording(false);
        return;
      }
      const combo = comboFromEvent(e, IS_MAC);
      if (!combo) return; // still only modifiers
      const problem = validateCombo(combo, def.scope);
      if (problem) {
        setError(problem);
        return;
      }
      const other = usedBy(all, combo, def.id);
      setRecording(false);
      if (other) {
        setClash({ combo, other });
        return;
      }
      setError(null);
      onChange(combo);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, def, all, onChange]);

  const otherName = clash ? SHORTCUTS.find((s) => s.id === clash.other)?.label : "";
  return (
    <div className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-[180px] flex-1">
          <div className="text-[13.5px] font-bold">{def.label}</div>
          <div className="text-xs text-muted">{def.hint}</div>
        </div>
        {recording ? <span className="animate-pulse text-[13px] font-bold text-brand">Press the new keys… (Esc to cancel)</span> : <Keycaps combo={value} />}
        <div className="flex gap-1">
          <Button onClick={() => (setError(null), setClash(null), setRecording((r) => !r))}>{recording ? "Cancel" : "Change"}</Button>
          {value && (
            <Button variant="ghost" title="Turn this shortcut off" onClick={() => (setError(null), setClash(null), onChange(""))}>
              Clear
            </Button>
          )}
          {!isDefault && (
            <Button variant="ghost" title={def.default ? "Back to the default keys" : "Back to not set"} onClick={() => (setError(null), setClash(null), onChange(def.default))}>
              Reset
            </Button>
          )}
        </div>
      </div>
      {error && <div className="text-xs font-bold text-warn">{error}</div>}
      {clash && (
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-warn">
          <Keycaps combo={clash.combo} /> is already used by “{otherName}”.
          <Button className="px-2 py-0.5 text-[12px]" onClick={() => (onChange(clash.combo, clash.other), setClash(null))}>
            Use it here instead
          </Button>
          <Button variant="ghost" className="px-2 py-0.5 text-[12px]" onClick={() => setClash(null)}>
            Keep the old one
          </Button>
        </div>
      )}
    </div>
  );
}
