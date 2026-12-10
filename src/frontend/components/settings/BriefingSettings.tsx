import { Card, CardTitle, Field, FormGrid, IconLabel, Input, SECTION_ICONS, Segmented, Switch } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Daily briefing: on/off, the latest time for the full version, what happens after it, overdue count. */
export function BriefingSettings({ cfg, onSet }: SettingsSectionProps) {
  const on = cfg.briefing_enabled !== "no";
  return (
    <Card id="set-briefing">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-briefing"]}>Daily briefing</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Morning briefing" help="The first time you use your Mac each day (from 4 am), buddy sums up today's tasks and reminders. Type “briefing” to hear it again.">
          <Switch label="Morning briefing" checked={on} onChange={(v) => onSet("briefing_enabled", v ? "yes" : "no")} />
        </Field>
        <Field label="Latest time" help="After this, the first open of the day gets the afternoon version instead.">
          <Input type="time" aria-label="Latest time" disabled={!on} value={cfg.briefing_window_end} onChange={(e) => onSet("briefing_window_end", e.target.value || "14:00")} />
        </Field>
        <Field label="Later in the day">
          <Segmented
            label="Later in the day"
            value={cfg.briefing_afternoon_mode}
            onChange={(v) => onSet("briefing_afternoon_mode", v)}
            options={[
              { value: "short", label: "Short version", hint: "“Good afternoon! 2 tasks left today.”" },
              { value: "skip", label: "Skip it" },
            ]}
          />
        </Field>
        <Field label="Mention overdue tasks">
          <Switch label="Mention overdue tasks" checked={cfg.briefing_show_overdue !== "no"} disabled={!on} onChange={(v) => onSet("briefing_show_overdue", v ? "yes" : "no")} />
        </Field>
      </FormGrid>
    </Card>
  );
}
