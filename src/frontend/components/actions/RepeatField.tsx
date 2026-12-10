import type { Weekday } from "@shared/types/action";
import type { ActionDraft, RepeatChip } from "@lib/actions/draft";
import { Chip, Chips, Field, Row, Stack } from "../ui";

const CHIPS: { value: RepeatChip; label: string; hint?: string }[] = [
  { value: "never", label: "Never" },
  { value: "daily", label: "Daily" },
  { value: "weekdays", label: "Weekdays", hint: "Monday to Friday" },
  { value: "weekly", label: "Weekly", hint: "Pick the days below" },
  { value: "monthly", label: "Monthly", hint: "Same date each month (the 31st falls on the last day of short months)" },
];

const DAYS: { value: Weekday; label: string }[] = [
  { value: "MO", label: "M" },
  { value: "TU", label: "T" },
  { value: "WE", label: "W" },
  { value: "TH", label: "T" },
  { value: "FR", label: "F" },
  { value: "SA", label: "S" },
  { value: "SU", label: "S" },
];
const DAY_NAMES: Record<Weekday, string> = { MO: "Monday", TU: "Tuesday", WE: "Wednesday", TH: "Thursday", FR: "Friday", SA: "Saturday", SU: "Sunday" };

/** Repeat chips; "Weekly" adds one pixel-square toggle per day. Completing one never completes the next. */
export function RepeatField({ d, set }: { d: ActionDraft; set: (p: Partial<ActionDraft>) => void }) {
  const toggle = (day: Weekday) => set({ days: d.days.includes(day) ? d.days.filter((x) => x !== day) : [...d.days, day] });
  return (
    <Field label="Repeat" help="Ticking off today's one never ticks off tomorrow's.">
      <Stack className="gap-2">
        <Chips label="Repeat" value={d.repeat} onChange={(repeat) => set({ repeat })} options={CHIPS} />
        {d.repeat === "weekly" && (
          <Row className="gap-1" role="group" aria-label="Repeat on">
            {DAYS.map((day) => (
              <Chip key={day.value} on={d.days.includes(day.value)} aria-pressed={d.days.includes(day.value)} aria-label={DAY_NAMES[day.value]} className="size-8 justify-center rounded-[4px] p-0 font-comic text-[15px]" onClick={() => toggle(day.value)}>
                {day.label}
              </Chip>
            ))}
          </Row>
        )}
      </Stack>
    </Field>
  );
}
