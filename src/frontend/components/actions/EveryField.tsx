import type { ActionDraft } from "@lib/actions/draft";
import { when as W } from "../../services/api";
import { Chips, Field, FormGrid, Input, Muted, Row, Switch } from "../ui";

const label = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60}`);

/** "Every N minutes", and the hours it may fire in (so water reminders sleep at night). */
export function EveryField({ d, set }: { d: ActionDraft; set: (p: Partial<ActionDraft>) => void }) {
  return (
    <FormGrid>
      <Field label="Every" help="How often Buddy reminds you. Tapping Done restarts the clock.">
        <Chips label="Every" value={d.every} onChange={(every) => set({ every })} options={W.EVERY_CHOICES.map((m) => ({ value: m, label: label(m) }))} />
      </Field>
      <Field label="Only between" help="Outside these hours Buddy waits until they start again.">
        <Row>
          <Switch label="Only between these hours" checked={d.activeHours} onChange={(activeHours) => set({ activeHours })} />
          <Input type="time" aria-label="From" disabled={!d.activeHours} value={d.activeStart} onChange={(e) => set({ activeStart: e.target.value })} />
          <Muted>to</Muted>
          <Input type="time" aria-label="Until" disabled={!d.activeHours} value={d.activeEnd} onChange={(e) => set({ activeEnd: e.target.value })} />
        </Row>
      </Field>
    </FormGrid>
  );
}
