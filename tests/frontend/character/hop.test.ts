import { describe, expect, it } from "vitest";
import { HOP_ANIM, hopEnded } from "@frontend/components/character/hop";

describe("the happy hop", () => {
  it("is a cheer on the web", () => {
    expect(HOP_ANIM).toBe("hang_happy");
  });

  it("ends at rest", () => {
    expect(hopEnded("hang_happy", "swing")).toBeNull();
  });

  it("ends even when a drag, a return or a screen-wide swing started during it (else the sparkle pose sticks forever)", () => {
    for (const mode of ["drag", "stretch", "return", "traverse"] as const) expect(hopEnded("hang_happy", mode)).toBeNull();
  });

  it("leaves a pose a scene set in the meantime", () => {
    expect(hopEnded("hang_happy", "scene")).toBe("hang_happy");
    expect(hopEnded("drink", "swing")).toBe("drink");
    expect(hopEnded(null, "swing")).toBeNull();
  });
});
