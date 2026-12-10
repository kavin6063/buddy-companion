import type { ActionDraft } from "@lib/actions/draft";
import type { WhenPreset } from "@lib/actions/when";
import { toLocalInput } from "@shared/time";
import { describe, when as W } from "../../services/api";
import { Chips, cn, Field, grow, I, Icon, Input, Row, Stack } from "../ui";

interface Props {
  d: ActionDraft;
  set: (p: Partial<ActionDraft>) => void;
  when: Date | null | "invalid";
  now: Date;
  error: string | null;
}

/** "When": quick chips, an exact picker, or a typed time, with the resolved moment read back. */
export function WhenField({ d, set, when, now, error }: Props) {
  const task = d.type === "task";
  const options = [...(task ? [{ value: "none" as const, label: "No date", hint: "Just keep it on the list" }] : []), ...W.WHEN_PRESETS.map((p) => ({ value: p.id, label: p.label, hint: p.hint }))];
  const pick = (p: WhenPreset) =>
    set({ whenPreset: p, whenText: "", whenPick: p === "pick" ? d.whenPick || toLocalInput((W.resolvePreset("in1h", now) ?? now).toISOString()) : d.whenPick });
  return (
    <Field
      label={task ? "Due" : d.type === "alarm" ? "Rings at" : "When"}
      help="Pick a moment, or type it like you'd say it: “fri 5pm”, “in 2 hours”, “tomorrow 9am”."
      error={error}
    >
      <Stack className="gap-2">
        <Chips<WhenPreset | "typed"> label="When" value={d.whenText.trim() ? "typed" : d.whenPreset} onChange={(p) => p !== "typed" && pick(p)} options={options} />
        <Row className="gap-2.5">
          {d.whenPreset === "pick" && !d.whenText.trim() && (
            <Input type="datetime-local" className="[color-scheme:dark]" aria-label="Exact date and time" value={d.whenPick} onChange={(e) => set({ whenPick: e.target.value })} />
          )}
          <Input className={cn(grow, "max-w-[300px]")} aria-label="Type a time" placeholder="…or type: fri 5pm, in 2 hours" value={d.whenText} onChange={(e) => set({ whenText: e.target.value })} />
          {when instanceof Date && (
            <span className="whitespace-nowrap font-extrabold text-brand-2 [html[data-suit=noir]_&]:text-fg" aria-live="polite">
              <Icon as={I.arrowRight} /> {describe.whenLabel(when, now)}
            </span>
          )}
          {when === "invalid" && <span className="text-xs text-warn">didn't get that yet…</span>}
        </Row>
      </Stack>
    </Field>
  );
}
