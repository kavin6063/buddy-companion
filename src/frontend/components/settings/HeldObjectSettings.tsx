import { useEffect, useRef, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { SayPayload } from "@lib/main";
import { HeldPreview } from "../character/HeldPreview";
import { HeldLookControls } from "../character/HeldLookControls";
import { heldLook, type HeldLook } from "../character/heldObjects";
import { isSuit, type Suit } from "../character/SpriteAnimations";
import { Button, Card, CardTitle, EmojiPicker, Field, HelpTip, I, Icon, IconLabel, Row, Stack } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Each look field and the config key it is saved under. */
const LOOK_KEYS = [
  ["size", "held_size"],
  ["dx", "held_dx"],
  ["dy", "held_dy"],
  ["rot", "held_rot"],
] as const satisfies readonly (readonly [keyof HeldLook, string])[];

/** Action reminders: the default object buddy holds out, its size and where it sits relative to the hand. */
export function HeldObjectSettings({ cfg, onSet }: SettingsSectionProps) {
  const [look, setLook] = useState<HeldLook>(() => heldLook(cfg));
  const saved = useRef(look);
  const save = useRef(onSet);
  save.current = onSet;
  // sliders save shortly after you stop dragging, so the overlay doesn't reload on every pixel
  useEffect(() => {
    const t = setTimeout(() => {
      for (const [k, key] of LOOK_KEYS) if (look[k] !== saved.current[k]) save.current(key, String(look[k]));
      saved.current = look;
    }, 300);
    return () => clearTimeout(t);
  }, [look]);
  const suit: Suit = isSuit(cfg.suit) ? cfg.suit : "classic";
  const test = () =>
    void emit(EVENTS.say, { scene: true, preview: true, kind: "reminder", alertStyle: "swing", text: "Test reminder", detail: "This is how buddy visits look.", emoji: cfg.held_emoji } satisfies SayPayload);
  return (
    <Card id="set-held">
      <CardTitle>
        <IconLabel icon={I.play}>Buddy visits</IconLabel>{" "}
        <HelpTip text="When a task has a buddy visit, buddy drops by holding the task's emoji (or this default) next to the title." />
      </CardTitle>
      <div className="flex flex-wrap gap-4">
        <HeldPreview suit={suit} held={{ object: null, fallback: cfg.held_emoji || "🔔", ...look }} />
        <Stack className="min-w-[240px] flex-1 gap-3">
          <Field label="Default object" help="Used when a task doesn't pick its own.">
            <EmojiPicker value={cfg.held_emoji} onChange={(v) => onSet("held_emoji", v || "🔔")} />
          </Field>
          <HeldLookControls value={look} onChange={setLook} />
          <Row className="gap-2">
            <Button onClick={test}>
              <Icon as={I.play} className="mr-1" /> Test on the desktop
            </Button>
          </Row>
        </Stack>
      </div>
    </Card>
  );
}
