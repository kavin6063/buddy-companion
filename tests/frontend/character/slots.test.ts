import { describe, expect, it } from "vitest";
import { resolveSlots, type SlotInputs } from "@frontend/components/character/accessories/slots";

const base: SlotInputs = { asleep: false, batterySign: false, charging: false, headphones: false, music: false, weather: null };
const wet = { hand: "umbrella" as const, neck: "scarf" as const, face: "sunglasses" as const, rainParticles: true };

describe("accessory slots (PRD Tier 2 §2.3)", () => {
  it("stacks headphones, scarf and umbrella", () => {
    expect(resolveSlots({ ...base, headphones: true, music: true, weather: wet })).toEqual({ head: "headphones", face: "sunglasses", neck: "scarf", hand: "umbrella", badge: null, notes: true, rain: true });
  });
  it("the low-battery sign beats the umbrella for the hand", () => {
    expect(resolveSlots({ ...base, batterySign: true, weather: wet }).hand).toBe("sign");
    expect(resolveSlots({ ...base, batterySign: false, weather: wet }).hand).toBe("umbrella");
  });
  it("while asleep, hand and face items are put away, head and neck stay, and particles stop", () => {
    expect(resolveSlots({ ...base, asleep: true, headphones: true, music: true, batterySign: true, weather: wet })).toEqual({ head: "headphones", face: null, neck: "scarf", hand: null, badge: null, notes: false, rain: false });
  });
  it("music puts headphones on even through the speakers, together with the notes", () => {
    expect(resolveSlots({ ...base, music: true })).toMatchObject({ head: "headphones", notes: true });
    expect(resolveSlots({ ...base, headphones: true, music: false })).toMatchObject({ head: "headphones", notes: false });
    expect(resolveSlots({ ...base, music: false }).head).toBeNull();
  });
  it("a napping buddy keeps the music headphones but stops the notes", () => {
    expect(resolveSlots({ ...base, asleep: true, music: true })).toMatchObject({ head: "headphones", notes: false });
  });
  it("rain particles need actual rain, not an umbrella for rain soon", () => {
    expect(resolveSlots({ ...base, weather: { hand: "umbrella", rainParticles: false } })).toMatchObject({ hand: "umbrella", rain: false });
  });
  it("the charging battery beats the low-battery sign and the umbrella for the hand", () => {
    expect(resolveSlots({ ...base, charging: true, batterySign: true, weather: wet })).toMatchObject({ hand: "charging", badge: "charging" });
  });
  it("a battery badge sits on the head while the low-battery sign is up, never while asleep", () => {
    expect(resolveSlots({ ...base, batterySign: true }).badge).toBe("battery_low");
    expect(resolveSlots({ ...base }).badge).toBeNull();
    expect(resolveSlots({ ...base, asleep: true, batterySign: true }).badge).toBeNull();
  });
});
