import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { resolveSlots, sameLook, type HandItem, type Look, type WeatherLook } from "../components/character/accessories/slots";

export interface LookInputs {
  asleep: boolean;
  batterySign: boolean;
  charging: boolean;
  headphones: boolean;
  music: boolean;
  weather: WeatherLook | null;
}

export type Burst = { type: "hearts" | "sparkle"; n: number } | null;

export interface LookState {
  look: Look;
  /** The held value for the hand slot ("obj:sign_plug" / "obj:battery_charge" / "obj:umbrella") or null. */
  holding: string | null;
  burst: Burst;
  /** Fire a heart burst (a good mood). */
  hearts(): void;
}

const HELD: Record<HandItem, string> = { sign: "obj:sign_plug", charging: "obj:battery_charge", umbrella: "obj:umbrella" };

/** Resolves the accessory slots, keeps the hand pose in step with them, and pops a sparkle when something new is worn
 * (hearts when the charging battery comes up). */
export function useLook(i: LookInputs, buddy: RefObject<BuddyHandle | null>): LookState {
  const look = useMemo(() => resolveSlots(i), [i]);
  const prev = useRef<Look | null>(null);
  const [burst, setBurst] = useState<Burst>(null);
  const n = useRef(0);

  useEffect(() => {
    const p = prev.current;
    prev.current = look;
    if (p && sameLook(p, look)) return;
    if (!p || p.hand !== look.hand) buddy.current?.setHolding(look.hand ? "hang_bottle" : null);
    // a sparkle when a wearable goes on (not at launch, when the state is just being restored)
    const equipped = !!p && ((!p.head && look.head) || (!p.face && look.face) || (!p.neck && look.neck) || (!p.hand && look.hand === "umbrella"));
    if (p && look.hand === "charging" && p.hand !== "charging") setBurst({ type: "hearts", n: ++n.current });
    else if (equipped) setBurst({ type: "sparkle", n: ++n.current });
  }, [look, buddy]);

  return useMemo(() => ({ look, holding: look.hand ? HELD[look.hand] : null, burst, hearts: () => setBurst({ type: "hearts", n: ++n.current }) }), [look, burst]);
}
