import { Card, CardTitle, Field, FormGrid, IconLabel, Input, Row, SECTION_ICONS, Segmented, Switch } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Small talk: ambient lines, how chatty, click reactions, and quiet hours for anything unprompted. */
export function TalkSettings({ cfg, onSet }: SettingsSectionProps) {
  const quiet = cfg.quiet_hours_enabled === "yes";
  return (
    <Card id="set-talk">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-talk"]}>Small talk</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Little lines on its own" help="A friendly word when you come back from a break, start the day or finish a task. Never while you type, present or have Do Not Disturb on.">
          <Switch label="Little lines on its own" checked={cfg.smalltalk_enabled !== "no"} onChange={(v) => onSet("smalltalk_enabled", v ? "yes" : "no")} />
        </Field>
        <Field label="Chattiness" help="Quiet: at most 2 a day, 20 min apart. Balanced: about 5, 10 min apart. Chatty: up to 8, 3 min apart.">
          <Segmented
            label="Chattiness"
            value={cfg.smalltalk_chattiness}
            onChange={(v) => onSet("smalltalk_chattiness", v)}
            options={[
              { value: "quiet", label: "Quiet" },
              { value: "balanced", label: "Balanced" },
              { value: "chatty", label: "Chatty" },
            ]}
          />
        </Field>
        <Field label="Click reactions" help="Click buddy (or poke it a lot) for a little line. Double-click opens the chat, so does right-click → Chat.">
          <Switch label="Click reactions" checked={cfg.click_reactions !== "no"} onChange={(v) => onSet("click_reactions", v ? "yes" : "no")} />
        </Field>
        <Field label="Quiet hours" help="Nothing chatty during these hours; your own reminders still come through and the briefing waits until they end.">
          <Row>
            <Switch label="Quiet hours" checked={quiet} onChange={(v) => onSet("quiet_hours_enabled", v ? "yes" : "no")} />
            <Input type="time" aria-label="Quiet from" disabled={!quiet} value={cfg.quiet_hours_start} onChange={(e) => onSet("quiet_hours_start", e.target.value)} />
            <span>to</span>
            <Input type="time" aria-label="Quiet until" disabled={!quiet} value={cfg.quiet_hours_end} onChange={(e) => onSet("quiet_hours_end", e.target.value)} />
          </Row>
        </Field>
      </FormGrid>
    </Card>
  );
}
