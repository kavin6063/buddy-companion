// Accessory slot arbitration (PRD Tier 2 §2.3): what the buddy wears right now, given everything that wants a slot.
// Pure, so the precedence rules are unit tested.

export type HeadItem = "headphones";
export type FaceItem = "sunglasses";
export type NeckItem = "scarf";
export type HandItem = "sign" | "umbrella" | "charging";
/** A little battery drawn at the crown: the low-battery alert, or charging after a plug-in. */
export type BadgeItem = "battery_low" | "charging";

/** What the weather wants the buddy to wear (weather/look.ts). */
export interface WeatherLook {
  hand?: "umbrella";
  neck?: "scarf";
  face?: "sunglasses";
  /** Actual rain right now (never "rain soon"). */
  rainParticles: boolean;
}

export interface SlotInputs {
  /** Do Not Disturb: hand and face items are put away, every particle but zzz stops. */
  asleep: boolean;
  /** The low-battery sign is up (it beats the umbrella for the hand). */
  batterySign: boolean;
  /** The charger was just connected: the charging battery is held up (it beats everything for the hand). */
  charging: boolean;
  headphones: boolean;
  music: boolean;
  weather: WeatherLook | null;
}

export interface Look {
  head: HeadItem | null;
  face: FaceItem | null;
  neck: NeckItem | null;
  hand: HandItem | null;
  badge: BadgeItem | null;
  notes: boolean;
  rain: boolean;
}

export const EMPTY_LOOK: Look = { head: null, face: null, neck: null, hand: null, badge: null, notes: false, rain: false };

/**
 * Highest candidate per slot wins; a sleeping buddy keeps head and neck items only. Headphones go on for a headset
 * output and also whenever music plays (music mode, Spotify / Music), even through the speakers.
 */
export function resolveSlots(i: SlotInputs): Look {
  const w = i.weather;
  const hand: HandItem | null = i.charging ? "charging" : i.batterySign ? "sign" : w?.hand === "umbrella" ? "umbrella" : null;
  return {
    head: i.headphones || i.music ? "headphones" : null,
    neck: w?.neck === "scarf" ? "scarf" : null,
    face: !i.asleep && w?.face === "sunglasses" ? "sunglasses" : null,
    hand: i.asleep ? null : hand,
    badge: i.asleep ? null : i.charging ? "charging" : i.batterySign ? "battery_low" : null,
    notes: !i.asleep && i.music,
    rain: !i.asleep && !!w?.rainParticles,
  };
}

export const sameLook = (a: Look, b: Look): boolean => a.head === b.head && a.face === b.face && a.neck === b.neck && a.hand === b.hand && a.badge === b.badge && a.notes === b.notes && a.rain === b.rain;
