import { describe, expect, it } from "vitest";
import { personality, PERSONALITIES, PERSONALITY_IDS } from "@lib/ai/personality";

describe("personalities", () => {
  it.each(PERSONALITY_IDS)("%s keeps prompt lines short for the tiny model", (id) => {
    const p = PERSONALITIES[id];
    expect(p.identity.length).toBeLessThan(90);
    expect(p.style.length).toBeLessThan(200);
    expect(p.thanks(", Sam").length).toBeGreaterThan(0);
    expect(p.bye("").length).toBeGreaterThan(0);
  });
  it("falls back to cheerful for unknown values", () => {
    expect(personality("grumpy").id).toBe("cheerful");
    expect(personality(undefined).id).toBe("cheerful");
  });
});
