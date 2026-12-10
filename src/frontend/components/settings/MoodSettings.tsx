import { Button, Card, CardTitle, Field, FormGrid, IconLabel, Input, Row, SECTION_ICONS, Switch } from "../ui";
import type { SettingsSectionProps } from "./types";

/** The daily mood check-in: on/off, window, gentle mode, the support note, and the pause status. */
export function MoodSettings({ cfg, onSet }: SettingsSectionProps) {
  const paused = cfg.mood_paused_until ? Number(cfg.mood_paused_until) : 0;
  const pausedUntil = paused > Date.now() ? new Date(paused) : null;
  return (
    <Card id="set-mood">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-mood"]}>Mood check-in</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Daily check-in" help="Once a day buddy asks how you feel; answer with one tap. Type “mood 4” or use the menu bar any time.">
          <Switch label="Daily check-in" checked={cfg.mood_enabled !== "no"} onChange={(v) => onSet("mood_enabled", v ? "yes" : "no")} />
        </Field>
        <Field label="Ask between" help="The prompt only appears in this window, and never twice in a day.">
          <Row>
            <Input type="time" aria-label="From" value={cfg.mood_window_start} onChange={(e) => onSet("mood_window_start", e.target.value)} />
            <span>and</span>
            <Input type="time" aria-label="Until" value={cfg.mood_window_end} onChange={(e) => onSet("mood_window_end", e.target.value)} />
          </Row>
        </Field>
        <Field label="Gentle mode" help="After a low score buddy keeps quiet for the rest of the day: no chatter, fewer nudges. Reminders, the briefing and battery warnings still arrive.">
          <Switch label="Gentle mode" checked={cfg.mood_gentle_mode !== "no"} onChange={(v) => onSet("mood_gentle_mode", v ? "yes" : "no")} />
        </Field>
        <Field label="Support note" help="On the Mood page only, after a heavy week: a gentle note that talking to someone can help. Never a bubble.">
          <Switch label="Support note" checked={cfg.mood_support_hint !== "no"} onChange={(v) => onSet("mood_support_hint", v ? "yes" : "no")} />
        </Field>
        <Field label="Status" hint={pausedUntil ? `Paused until ${pausedUntil.toLocaleDateString()} after three skipped check-ins. Resume anytime.` : "Active."}>
          <Button disabled={!pausedUntil} onClick={() => onSet("mood_paused_until", "")}>
            Resume now
          </Button>
        </Field>
      </FormGrid>
    </Card>
  );
}
