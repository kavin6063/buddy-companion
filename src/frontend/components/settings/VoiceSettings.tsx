import { useEffect, useState } from "react";
import type { ConfigKey } from "@shared/config";
import { englishVoices, speak, startListening, stopListening, useVoice, voiceErrorText } from "../../services/voice";
import { Button, Card, CardTitle, Field, FormGrid, I, Icon, IconLabel, Muted, Row, SECTION_ICONS, Segmented, Select } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Voice replies and the microphone (speech-helper sidecar). */
export function VoiceSettings({ cfg, onSet }: SettingsSectionProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [heard, setHeard] = useState<string | null>(null);
  const { listening, partial, speaking } = useVoice();
  useEffect(() => void englishVoices().then(setVoices), []);
  const yesNo = (k: ConfigKey, label: string) => (
    <Segmented
      label={label}
      value={cfg[k] === "yes" ? "yes" : "no"}
      onChange={(v) => onSet(k, v)}
      options={[
        { value: "yes", label: "On" },
        { value: "no", label: "Off" },
      ]}
    />
  );
  return (
    <Card id="set-voice">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-voice"]}>Voice</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Voice replies" help="Buddy reads chat replies and speech bubbles aloud with a system voice. You can mute, pause or stop from the chat window.">
          {yesNo("voice_reply", "Voice replies")}
        </Field>
        <Field label="Voice" help="Any English voice installed on this Mac. Enhanced and Premium voices (downloaded in System Settings → Accessibility → Spoken Content) sound far more natural." hint={voices.length ? undefined : "No English voices found yet."}>
          <Row>
            <Select value={cfg.voice_name} onChange={(e) => onSet("voice_name", e.target.value)}>
              <option value="">Best available</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} {/premium/i.test(v.voiceURI) ? "★★" : /enhanced/i.test(v.voiceURI) ? "★" : ""} ({v.lang})
                </option>
              ))}
            </Select>
            <Button disabled={speaking} onClick={() => void speak(`Hi! I'm ${cfg.buddy_name}. I'll remind you to drink water every 45 minutes.`, cfg.voice_name)}>
              <Icon as={I.play} className="mr-1" /> Preview
            </Button>
          </Row>
        </Field>
        <Field label="Send spoken messages automatically" help="After you stop talking, the words wait a moment in the box and are sent on their own. Off: they stay in the box for you to send.">
          {yesNo("voice_autosend", "Send spoken messages automatically")}
        </Field>
        <Field label="Use Apple's servers if needed" help="Speech is recognised on this Mac. If on-device recognition isn't installed for English, this lets Buddy send audio to Apple instead of failing.">
          {yesNo("voice_server", "Use Apple's servers if needed")}
        </Field>
        <Field label="Microphone" help="Checks the permission and recognition. The first time, macOS asks for microphone and speech-recognition access." className="min-[820px]:col-span-2">
          <Row>
            <Button
              disabled={speaking}
              onClick={() => {
                if (listening) return void stopListening(false);
                setHeard(null);
                void startListening(
                  { onFinal: (t) => setHeard(`Heard: “${t}”`), onError: (c, m) => setHeard(voiceErrorText(c, m).text) },
                  { allowServer: cfg.voice_server === "yes" },
                );
              }}
            >
              {listening ? <IconLabel icon={I.stop}>Stop</IconLabel> : <IconLabel icon={I.mic}>Test microphone</IconLabel>}
            </Button>
            <Muted className="text-xs">{listening ? partial || "Listening… say something" : (heard ?? "")}</Muted>
          </Row>
        </Field>
      </FormGrid>
    </Card>
  );
}
