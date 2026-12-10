import { useState } from "react";
import { Button, Chip, I, Icon, Input, Row, Stack } from "../ui";

const PRESETS = [
  { label: "Standard", levels: [20, 10, 5] },
  { label: "Early", levels: [30, 15, 5] },
  { label: "Late", levels: [10, 5] },
];

/** Mirrors domain/power/battery.py: warning points are whole percents in this range. */
const RANGE = { min: 1, max: 95 };
const DEFAULT_LEVELS = [20, 10, 5];

/** "20,10,5" → unique valid levels, highest first (the backend applies the same rule when it reads the key). */
function parseLevels(v: string): number[] {
  const ok = new Set(v.split(",").map(Number).filter((n) => Number.isInteger(n) && n >= RANGE.min && n <= RANGE.max));
  return ok.size ? [...ok].sort((a, b) => b - a) : DEFAULT_LEVELS;
}

interface Props {
  /** Config `battery_levels` ("20,10,5"). */
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** The battery warning points: one chip per level (× removes it), a box to add one, and a few presets. */
export function BatteryLevels({ value, disabled, onChange }: Props) {
  const levels = parseLevels(value);
  const [draft, setDraft] = useState("");
  const { min, max } = RANGE;
  const n = Number(draft);
  const valid = Number.isInteger(n) && n >= min && n <= max && !levels.includes(n);
  const save = (next: number[]) => onChange(parseLevels(next.join(",")).join(","));
  const add = () => {
    if (!valid) return;
    save([...levels, n]);
    setDraft("");
  };
  return (
    <Stack>
      <Row>
        {levels.map((l) => (
          <Chip key={l} type="button" disabled={disabled || levels.length === 1} onClick={() => save(levels.filter((x) => x !== l))} aria-label={`Remove ${l}%`} title={levels.length === 1 ? "Keep at least one level" : `Remove ${l}%`}>
            {l}% <Icon as={I.close} />
          </Chip>
        ))}
      </Row>
      <Row>
        <Input
          type="number"
          min={min}
          max={max}
          className="w-24"
          aria-label="New warning level"
          placeholder="e.g. 30"
          disabled={disabled}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <Button disabled={disabled || !valid} onClick={add}>
          <Icon as={I.plus} /> Add level
        </Button>
        {PRESETS.map((p) => (
          <Button key={p.label} variant="ghost" disabled={disabled} onClick={() => save(p.levels)} title={p.levels.map((l) => `${l}%`).join(", ")}>
            {p.label}
          </Button>
        ))}
      </Row>
    </Stack>
  );
}
