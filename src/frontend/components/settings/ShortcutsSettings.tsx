import { defaultShortcuts, FIXED_KEYS, resolveShortcuts, SHORTCUTS, toOverrides, type ShortcutMap } from "@shared/shortcuts";
import { Keycaps, ShortcutRow } from "./ShortcutRecorder";
import { Button, Card, CardTitle, IconLabel, Row, SECTION_ICONS } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Every keyboard shortcut, grouped by where it works, each with a click-to-record editor. */
export function ShortcutsSettings({ cfg, onSet }: SettingsSectionProps) {
  const map = resolveShortcuts(cfg);
  const customised = Object.keys(toOverrides(map)).length > 0;
  const save = (next: ShortcutMap) => onSet("shortcuts", JSON.stringify(toOverrides(next, cfg.hotkey)));
  const group = (scope: "global" | "chat", title: string, note: string) => (
    <div>
      <div className="font-comic text-[17px] tracking-[1px] text-brand">{title}</div>
      <div className="mb-1 text-xs text-muted">{note}</div>
      {SHORTCUTS.filter((s) => s.scope === scope).map((def) => (
        <ShortcutRow
          key={def.id}
          def={def}
          value={map[def.id]}
          all={map}
          onChange={(combo, clear) => save({ ...map, [def.id]: combo, ...(clear ? { [clear]: "" } : {}) })}
        />
      ))}
    </div>
  );
  return (
    <Card id="set-shortcuts">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-shortcuts"]}>Shortcuts</IconLabel>
      </CardTitle>
      {group("global", "Anywhere on your Mac", "Work in any app. Changes apply right away.")}
      {group("chat", "In the chat window", "Work only while the chat window is in front.")}
      <div>
        <div className="font-comic text-[17px] tracking-[1px] text-brand">Always</div>
        <div className="mb-1 text-xs text-muted">These can't be changed.</div>
        {FIXED_KEYS.map((k) => (
          <div key={k.keys} className="flex items-center gap-3 border-b border-line py-1.5 last:border-b-0">
            <span className="flex-1 text-[13px]">{k.label}</span>
            <Keycaps combo={k.keys} />
          </div>
        ))}
      </div>
      <Row>
        <Button variant="ghost" disabled={!customised} onClick={() => save(defaultShortcuts())}>
          Reset all to defaults
        </Button>
      </Row>
    </Card>
  );
}
