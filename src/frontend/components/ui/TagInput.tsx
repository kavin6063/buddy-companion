import { useId, useMemo, useRef, useState } from "react";
import { Button } from "./Button";
import { Tag } from "./Tag";

const split = (s: string) =>
  s
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

interface Props {
  /** Comma-separated, as stored in tasks.tags. */
  value: string;
  onChange: (v: string) => void;
  suggestions?: string[];
  placeholder?: string;
  id?: string;
}

/** Tags as removable chips. Enter/comma adds, Backspace on empty removes the last; suggests known tags. */
export function TagInput({ value, onChange, suggestions = [], placeholder = "Add a tag…", id }: Props) {
  const tags = split(value);
  const [text, setText] = useState("");
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const set = (next: string[]) => onChange([...new Set(next)].join(", "));
  const add = (raw: string) => {
    const t = raw.trim().replace(/^#/, "");
    if (t) set([...tags, t]);
    setText("");
  };
  const options = useMemo(() => suggestions.filter((s) => !tags.includes(s)), [suggestions, tags]);

  return (
    <div className="flex min-h-[38px] cursor-text flex-wrap items-center gap-[5px] rounded-lg border-2 border-line bg-bg px-1.5 py-1 focus-within:border-brand" onClick={() => inputRef.current?.focus()}>
      {tags.map((t) => (
        <Tag key={t} className="gap-0.5 py-px pl-[9px] pr-1 text-xs">
          #{t}
          <Button variant="bare" className="px-[5px] leading-none text-muted hover:enabled:text-warn" aria-label={`Remove tag ${t}`} onClick={() => set(tags.filter((x) => x !== t))}>
            ×
          </Button>
        </Tag>
      ))}
      <input
        ref={inputRef}
        className="min-w-20 flex-1 border-0 bg-transparent px-1 py-[3px] outline-none"
        id={id}
        list={listId}
        value={text}
        placeholder={tags.length ? "" : placeholder}
        onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && tags.length) set(tags.slice(0, -1));
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={listId}>
        {options.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
