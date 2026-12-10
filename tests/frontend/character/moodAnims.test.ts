import { describe, expect, it } from "vitest";
import { HANG_MOOD } from "@frontend/components/character/moodAnims";
import { SPRITE } from "@frontend/components/character/SpriteAnimations";
import type { Mood } from "@lib/mood/mood";

const MOODS: Mood[] = ["neutral", "happy", "curious", "alert", "thinking", "sleepy", "talk", "sad", "working"];

describe("mood → pose table", () => {
  it("covers every mood with a real buddy row (or the plain hang)", () => {
    for (const m of MOODS) {
      expect(m in HANG_MOOD, m).toBe(true);
      const a = HANG_MOOD[m];
      if (a != null) expect(SPRITE.anims[a], m).toBeDefined();
    }
    expect(HANG_MOOD.sleepy).toBe("hang_sleep");
    expect(HANG_MOOD.working).toBe("hang_laptop");
  });
});
