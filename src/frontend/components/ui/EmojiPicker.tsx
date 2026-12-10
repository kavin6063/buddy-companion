import { useState } from "react";
import { Chips, type ChipOption } from "./Chips";
import { Input } from "./Controls";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { I } from "./icons";

/** Quick picks for what the buddy holds; "obj:bottle" is the hand-drawn pixel water bottle (no emoji of its own). */
export const HELD_PRESETS: { value: string; glyph: string; hint: string }[] = [
  { value: "obj:bottle", glyph: "", hint: "Pixel water bottle (with splashes)" },
  { value: "💧", glyph: "💧", hint: "Water drop" },
  { value: "☕", glyph: "☕", hint: "Break" },
  { value: "💪", glyph: "💪", hint: "Stretch / exercise" },
  { value: "💻", glyph: "💻", hint: "Work" },
  { value: "🧘", glyph: "🧘", hint: "Breathe" },
  { value: "💊", glyph: "💊", hint: "Meds" },
  { value: "📚", glyph: "📚", hint: "Read" },
  { value: "🍎", glyph: "🍎", hint: "Eat" },
  { value: "🎯", glyph: "🎯", hint: "Focus" },
  { value: "🔔", glyph: "🔔", hint: "Bell" },
];

/** The first user-perceived character (so "👍🏽" or "🧑‍💻" stay whole). */
export function firstGrapheme(s: string): string {
  const t = s.trim();
  if (!t) return "";
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  return seg ? ([...seg.segment(t)][0]?.segment ?? "") : [...t][0];
}

/**
 * Picks what the buddy holds in an action reminder: a preset chip or any emoji typed / pasted in the box.
 * `value` null = "use the default" when `allowDefault` is set.
 */
export function EmojiPicker({
  value,
  onChange,
  label = "Buddy holds",
  allowDefault,
  defaultGlyph = "🔔",
  className,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  label?: string;
  /** Offer a "Default" chip (the avatar's default object). */
  allowDefault?: boolean;
  defaultGlyph?: string;
  className?: string;
}) {
  const custom = value && !HELD_PRESETS.some((p) => p.value === value) ? value : "";
  const [text, setText] = useState(custom);
  const options: ChipOption<string | null>[] = [
    ...(allowDefault ? [{ value: null, label: <span className="text-[12px]">Default {defaultGlyph}</span>, hint: "Use the avatar's default (Settings → Look)" }] : []),
    ...HELD_PRESETS.map((p) => ({ value: p.value, label: p.glyph ? <span className="text-[16px] leading-none">{p.glyph}</span> : <span className="text-[12px]"><Icon as={I.water} /> Bottle</span>, hint: p.hint })),
  ];
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <Chips label={label} value={custom ? "__custom" : value} onChange={(v) => (setText(""), onChange(v))} options={options} />
      <Input
        aria-label="Any emoji"
        placeholder="any 🙂"
        value={text || custom}
        className="w-[72px] text-center text-[16px]"
        onChange={(e) => {
          const g = firstGrapheme(e.target.value);
          setText(g);
          if (g) onChange(g);
        }}
      />
    </div>
  );
}
