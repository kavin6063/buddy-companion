import { Card, CardTitle, Field, FormGrid, IconLabel, Muted, SECTION_ICONS, Segmented, Switch } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Do Not Disturb ("shh"): default mode, nap corner and the critical-battery exception. */
export function DndSettings({ cfg, onSet }: SettingsSectionProps) {
  return (
    <Card id="set-dnd">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-dnd"]}>Do Not Disturb</IconLabel>
      </CardTitle>
      <Muted>
        Type “shh”, “shh for 1 hour” or “shh until 3pm” in the chat or command bar, use the menu bar, right-click buddy, or press the shortcut (Settings → Shortcuts). “Wake up” ends it.
      </Muted>
      <FormGrid>
        <Field label="Mode" help="Soft: your reminders arrive as silent notifications and the briefing waits. Strict: reminders wait until buddy wakes, everything else is skipped.">
          <Segmented
            label="Mode"
            value={cfg.dnd_default_mode}
            onChange={(v) => onSet("dnd_default_mode", v)}
            options={[
              { value: "soft", label: "Soft" },
              { value: "strict", label: "Strict" },
            ]}
          />
        </Field>
        <Field label="Nap spot" help="Where buddy curls up, so it never naps on top of what you're doing.">
          <Segmented
            label="Nap spot"
            value={cfg.dnd_sleep_corner}
            onChange={(v) => onSet("dnd_sleep_corner", v)}
            options={[
              { value: "auto", label: "Nearest corner" },
              { value: "bottom-left", label: "Bottom left" },
              { value: "bottom-right", label: "Bottom right" },
            ]}
          />
        </Field>
        <Field label="Critical battery" help="At the lowest battery level a silent notification still gets through soft Do Not Disturb, so you don't lose unsaved work.">
          <Switch label="Critical battery exception" checked={cfg.dnd_battery_exception !== "no"} onChange={(v) => onSet("dnd_battery_exception", v ? "yes" : "no")} />
        </Field>
      </FormGrid>
    </Card>
  );
}
