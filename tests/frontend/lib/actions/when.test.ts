import { describe, expect, it } from "vitest";
import { resolvePreset } from "@lib/actions/when";

const SAT_14 = new Date(2026, 9, 24, 14, 0); // Sat 24 Oct 2026 14:00 local
const iso = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo, d, h, mi).toISOString();

describe("resolvePreset", () => {
  it("resolves relative presets", () => {
    expect(resolvePreset("in1h", SAT_14)!.getTime()).toBe(SAT_14.getTime() + 3_600_000);
    expect(resolvePreset("tomorrow9", SAT_14)!.toISOString()).toBe(iso(2026, 9, 25, 9));
    expect(resolvePreset("nextMon9", SAT_14)!.toISOString()).toBe(iso(2026, 9, 26, 9));
    expect(resolvePreset("none", SAT_14)).toBeNull();
    expect(resolvePreset("pick", SAT_14)).toBeNull();
  });
  it("'this evening' rolls to tomorrow once it's past 18:00", () => {
    expect(resolvePreset("evening", SAT_14)!.toISOString()).toBe(iso(2026, 9, 24, 18));
    expect(resolvePreset("evening", new Date(2026, 9, 24, 19, 30))!.toISOString()).toBe(iso(2026, 9, 25, 18));
  });
  it("next Monday from a Monday is a week later", () => {
    expect(resolvePreset("nextMon9", new Date(2026, 9, 26, 8))!.toISOString()).toBe(iso(2026, 10, 2, 9));
  });
});
