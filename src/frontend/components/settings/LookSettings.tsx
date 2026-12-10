import { Suspense } from "react";
import type { ConfigKey } from "@shared/config";
import { avatars, mutate, type Avatar } from "../../services/api";
import { lazyNamed } from "../../services/lazy";
import { PixelCanvas } from "../character/PixelCanvas";
import { evictSheet, SPRITE, SUITS } from "../character/SpriteAnimations";
import { Card, CardTitle, ConfirmButton, Field, I, Icon, IconLabel, SECTION_ICONS, Segmented, SuitCard } from "../ui";
import { HeldObjectSettings } from "./HeldObjectSettings";
import type { SettingsSectionProps } from "./types";

const AvatarStudio = lazyNamed(() => import("../avatar/AvatarStudio"), "AvatarStudio");

interface LookSettingsProps {
  cfg: SettingsSectionProps["cfg"];
  /** Custom avatars (loaded by the page so they're ready when this tab opens). */
  customs: Avatar[] | undefined;
  onSet: (k: ConfigKey, v: string) => Promise<void>;
}

/** Suit (built-in or custom avatar) and size, the held-object look, and the avatar studio. */
export function LookSettings({ cfg, customs, onSet: set }: LookSettingsProps) {
  const removeAvatar = async (id: number) => {
    const suit = avatars.avatarSuit(id);
    await mutate(() => avatars.remove(id));
    evictSheet(suit);
    if (cfg.suit === suit) await set("suit", "classic");
  };
  const { frameH } = SPRITE;
  const px = (n: number) => `${Math.round(frameH * n)} px`;

  return (
    <>
      <Card id="set-look">
        <CardTitle>
          <IconLabel icon={SECTION_ICONS["set-look"]}>Suit &amp; size</IconLabel>
        </CardTitle>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Suit">
          {SUITS.map((s) => (
            <SuitCard key={s.id} role="radio" aria-checked={cfg.suit === s.id} selected={cfg.suit === s.id} onClick={() => void set("suit", s.id)}>
              <PixelCanvas anim={cfg.suit === s.id ? "happy" : "idle"} scale={2} suit={s.id} />
              <span className="text-xs font-bold">{s.label}</span>
            </SuitCard>
          ))}
          {customs?.map((a) => {
            const id = avatars.avatarSuit(a.id);
            return (
              <div key={a.id} className="relative">
                <SuitCard role="radio" aria-checked={cfg.suit === id} selected={cfg.suit === id} onClick={() => void set("suit", id)}>
                  <PixelCanvas anim={cfg.suit === id ? "happy" : "idle"} scale={2} suit={id} />
                  <span className="text-xs font-bold">{a.name}</span>
                </SuitCard>
                <span className="absolute right-0.5 top-0.5">
                  <ConfirmButton tip={`Delete avatar “${a.name}”`} label={<Icon as={I.close} />} confirmLabel="Sure?" onConfirm={() => void removeAvatar(a.id)} />
                </span>
              </div>
            );
          })}
        </div>
        <Field label="Buddy size on desktop" help={`How big buddy is on your screen. Small is ${px(1)} tall.`}>
          <Segmented
            label="Buddy size"
            value={cfg.buddy_scale}
            onChange={(v) => void set("buddy_scale", v)}
            options={[
              { value: "1", label: "Small", hint: `${px(1)} — cute` },
              { value: "2", label: "Normal", hint: px(2) },
              { value: "3", label: "Large", hint: px(3) },
            ]}
          />
        </Field>
      </Card>
      <HeldObjectSettings cfg={cfg} onSet={(k, v) => void set(k, v)} />
      <Suspense fallback={null}>
        <AvatarStudio />
      </Suspense>
    </>
  );
}
