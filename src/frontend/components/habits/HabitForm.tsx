import { useState } from "react";
import type { Habit, HabitFrequency, HabitInput } from "@shared/types/habit";
import { Button, cardStyles, controlStyles, Field, FieldError, grow, Segmented, Stepper, TitleInput, TitleRow } from "../ui";

const PLACEHOLDERS = ["New habit, e.g. Read 10 pages", "New habit, e.g. Stretch", "New habit, e.g. Journal"];

export function HabitForm({ initial, onSave, onCancel }: { initial?: Habit; onSave: (h: HabitInput) => unknown; onCancel?: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [frequency, setFrequency] = useState<HabitFrequency>(initial?.frequency ?? "daily");
  const [target, setTarget] = useState(initial?.target ?? 1);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [placeholder] = useState(() => PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)]);
  return (
    <form
      className={cardStyles({ webbed: true })}
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setError("Name your habit first");
        onSave({ name: name.trim(), frequency, target, description: description.trim() });
        if (!initial) {
          setName("");
          setDescription("");
          setTarget(1);
        }
      }}
      onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
    >
      <TitleRow>
        <TitleInput
          aria-label="Habit name"
          aria-invalid={error ? true : undefined}
          autoFocus={!!initial}
          value={name}
          onChange={(e) => (setName(e.target.value), setError(null))}
          placeholder={placeholder}
        />
        <Button type="submit" variant="primary">
          {initial ? "Save" : "Add"}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </TitleRow>
      {error && <FieldError>{error}</FieldError>}
      <div className="flex flex-wrap items-start gap-x-[18px] gap-y-3.5">
        <Field label="Times" help="How many check-ins make the period complete, e.g. 8 glasses a day or 3 workouts a week.">
          <Stepper label="Times per period" value={target} onChange={setTarget} min={1} max={50} />
        </Field>
        <Field label="Per" help="Daily habits reset every morning; weekly ones every Monday. Missing a period breaks the streak.">
          <Segmented
            label="Frequency"
            value={frequency}
            onChange={setFrequency}
            options={[
              { value: "daily", label: "Day" },
              { value: "weekly", label: "Week" },
            ]}
          />
        </Field>
        <Field label="Why it matters" className={grow} hint="Optional — buddy can remind you of this.">
          <input className={controlStyles()} value={description} placeholder="e.g. More energy in the afternoon" onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>
    </form>
  );
}
