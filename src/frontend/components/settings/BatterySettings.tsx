import { Card, CardTitle, Field, FormGrid, IconLabel, SECTION_ICONS, Select, Switch } from "../ui";
import { BatteryLevels } from "./BatteryLevels";
import type { SettingsSectionProps } from "./types";

/** Low-battery sign: on/off, warning levels, the critical notification, the plugged-in cheer and the "charged to" note. */
export function BatterySettings({ cfg, onSet }: SettingsSectionProps) {
  const on = cfg.battery_enabled !== "no";
  return (
    <Card id="set-battery">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-battery"]}>Battery</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Low-battery sign" help="When you're on battery and it runs low, buddy holds up a “plug me in” sign. Desktop Macs never see it.">
          <Switch label="Low-battery sign" checked={on} onChange={(v) => onSet("battery_enabled", v ? "yes" : "no")} />
        </Field>
        <Field label="Warn at" help="Each point warns once per discharge (1-95%). The lowest one is the critical warning; plugging in resets them all." className="min-[820px]:col-span-2">
          <BatteryLevels value={cfg.battery_levels} disabled={!on} onChange={(v) => onSet("battery_levels", v)} />
        </Field>
        <Field label="Critical notification" help="A silent notification at the lowest level, even during Do Not Disturb.">
          <Switch label="Critical notification" checked={cfg.battery_critical_notification !== "no"} disabled={!on} onChange={(v) => onSet("battery_critical_notification", v ? "yes" : "no")} />
        </Field>
        <Field label="Celebrate when plugged in" help="A charging battery held up, hearts and a thank-you every time you connect the charger.">
          <Switch label="Celebrate when plugged in" checked={cfg.battery_celebrate !== "no"} disabled={!on} onChange={(v) => onSet("battery_celebrate", v ? "yes" : "no")} />
        </Field>
        <Field label="Tell me when charged to" help="A gentle note while charging: buddy waves a full battery where he hangs, with a short bubble and no sound.">
          <Select aria-label="Tell me when charged to" value={cfg.battery_charged_at} disabled={!on} onChange={(e) => onSet("battery_charged_at", e.target.value)}>
            <option value="">Off</option>
            {["80", "85", "90", "100"].map((v) => (
              <option key={v} value={v}>
                {v}%
              </option>
            ))}
          </Select>
        </Field>
      </FormGrid>
    </Card>
  );
}
