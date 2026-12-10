import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { audio, type AudioDevice, type Output } from "../../services/sensingClient";
import { Button, Card, CardTitle, Field, FormGrid, IconLabel, Muted, SECTION_ICONS, Segmented, Switch } from "../ui";
import type { SettingsSectionProps } from "./types";

const DeniedList = z.array(z.enum(["Spotify", "Music"])).catch([]);

/** Headphones, music notes, the opt-in Spotify / Music detection and the "treat this device as" correction. */
export function AudioSettings({ cfg, onSet }: SettingsSectionProps) {
  const [device, setDevice] = useState<AudioDevice | null>(null);
  const [override, setOverride] = useState<Output | "auto">("auto");
  const denied = DeniedList.parse(JSON.parse(cfg.music_denied || "[]"));
  const detect = cfg.audio_detect_music_apps === "yes";

  useEffect(() => {
    let alive = true;
    audio
      .current()
      .then((c) => {
        if (!alive) return;
        setDevice(c.device);
        setOverride(c.override ?? "auto");
      })
      .catch((e) => console.warn("reading the audio device failed", e));
    return () => {
      alive = false;
    };
  }, []);

  const treatAs = (v: string) => {
    if (!device) return;
    const next = v === "headphones" || v === "speakers" ? v : "auto";
    setOverride(next);
    void audio.setOverride(device.name, next).catch((e) => console.error("saving the device correction failed", e));
  };

  return (
    <Card id="set-audio">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-audio"]}>Audio</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Headphones" help="Buddy puts on headphones when a headset or AirPods are your sound output. No permission needed.">
          <Switch label="Headphones" checked={cfg.audio_headphones_visual !== "no"} onChange={(v) => onSet("audio_headphones_visual", v ? "yes" : "no")} />
        </Field>
        <Field label="Music notes" help="Notes and a little bop while music plays. Needs music detection below, or “music on” in the command bar for browser music.">
          <Switch label="Music notes" checked={cfg.audio_music_visual !== "no"} onChange={(v) => onSet("audio_music_visual", v ? "yes" : "no")} />
        </Field>
        <Field label="Occasional lines" help="A rare “headphones on!” or “music time!” line (at most one an hour, often none).">
          <Switch label="Occasional lines" checked={cfg.audio_speech_lines !== "no"} onChange={(v) => onSet("audio_speech_lines", v ? "yes" : "no")} />
        </Field>
        <Field
          label="Current output"
          help="If buddy misjudges a device (a Bluetooth speaker, say), tell it what this one is. Saved only on this Mac."
          hint={device ? device.name : "Couldn't read the audio devices."}
        >
          <Segmented
            label="Treat this device as"
            value={override}
            onChange={treatAs}
            options={[
              { value: "auto", label: "Auto" },
              { value: "headphones", label: "Headphones" },
              { value: "speakers", label: "Speakers" },
            ]}
          />
        </Field>
        <Field label="Music detection" className="min-[820px]:col-span-2" help="Buddy can dance when Spotify or Music is playing. macOS will ask for permission once per app. Buddy only checks whether music is playing, never what.">
          <div className="flex flex-wrap items-center gap-2">
            {detect ? (
              <Button onClick={() => onSet("audio_detect_music_apps", "no")}>Disable music detection</Button>
            ) : (
              <Button variant="primary" onClick={() => onSet("audio_detect_music_apps", "yes")}>
                Enable music detection
              </Button>
            )}
            {denied.length > 0 && (
              <>
                <Muted>Permission needed for {denied.join(" and ")}.</Muted>
                <Button variant="ghost" onClick={() => void invoke("open_system_settings", { pane: "automation" })}>
                  Open System Settings
                </Button>
                <Button variant="ghost" onClick={() => onSet("music_denied", "[]")}>
                  Try again
                </Button>
              </>
            )}
          </div>
        </Field>
      </FormGrid>
    </Card>
  );
}
