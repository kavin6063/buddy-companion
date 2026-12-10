import { useEffect, useRef, useState } from "react";
import { previewSound, SOUNDS, soundFor, type SoundId } from "../../services/alarmSound";
import { Button, Card, CardTitle, cn, I, Icon, IconLabel, Muted, PickLabel, SECTION_ICONS } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Which sound alarms and water reminders play, with a preview for each. */
export function SoundSettings({ cfg, onSet }: SettingsSectionProps) {
  const chosen = soundFor(cfg.alarm_sound).id;
  const [playing, setPlaying] = useState<SoundId | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const toggle = (id: SoundId) => {
    if (playing === id) return stop.current?.();
    setPlaying(id);
    stop.current = previewSound(id, () => setPlaying((p) => (p === id ? null : p)));
  };
  return (
    <Card id="set-sounds">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-sounds"]}>Alarm &amp; water sound</IconLabel>
      </CardTitle>
      <Muted className="-mt-1 text-[13px]">Plays when an alarm rings (on repeat until you stop it) and when Buddy brings your water (once).</Muted>
      <div role="radiogroup" aria-label="Alarm and water sound" className="grid grid-cols-1 gap-2.5 min-[620px]:grid-cols-2">
        {SOUNDS.map((s) => {
          const selected = chosen === s.id;
          const isPlaying = playing === s.id;
          return (
            <PickLabel key={s.id} selected={selected} className="gap-3 px-3 py-3 has-[input:focus-visible]:outline-[3px] has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-2">
              <input type="radio" name="alarm_sound" className="sr-only" checked={selected} onChange={() => onSet("alarm_sound", s.id)} />
              <span
                aria-hidden
                className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", selected ? "border-brand bg-brand text-white" : "border-line")}
              >
                {selected && <Icon as={I.check} className="text-[11px]" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-[14px]">{s.label}</b>
                <Muted className="text-xs">{s.seconds} s{selected ? " · in use" : ""}</Muted>
              </span>
              <Button
                variant="icon"
                className={cn("grid size-9 place-items-center rounded-full border-2 border-ink p-0 opacity-100", isPlaying ? "bg-brand text-white" : "bg-panel-2")}
                aria-label={`${isPlaying ? "Stop" : "Preview"} ${s.label}`}
                title={isPlaying ? "Stop" : "Preview"}
                onClick={(e) => {
                  e.preventDefault(); // don't also select the card
                  toggle(s.id);
                }}
              >
                <Icon as={isPlaying ? I.stop : I.play} />
              </Button>
            </PickLabel>
          );
        })}
      </div>
    </Card>
  );
}
