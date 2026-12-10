import { describe, expect, it } from "vitest";
import { displayEmoji, guessEmoji, propObject } from "@lib/reminders";

describe("held objects", () => {
  it("guesses an object from the title, or leaves it to the avatar default", () => {
    expect(guessEmoji("Drink water")).toBe("obj:bottle");
    expect(guessEmoji("Take a break")).toBe("☕");
    expect(guessEmoji("Call mom")).toBeNull();
  });
  it("built-in props display as a glyph; unknown props fall back", () => {
    expect(propObject("obj:bottle")).toBe("bottle");
    expect(propObject("obj:nope")).toBeNull();
    expect(displayEmoji("obj:bottle")).toBe("💧");
    expect(displayEmoji("obj:nope", "🔔")).toBe("🔔");
  });
});
