import { describe, expect, it } from "vitest";
import { frameAt, holdStill, isSleepAnim, isWorkAnim, SPRITE } from "@frontend/components/character/SpriteAnimations";

describe("SPRITE.head", () => {
  it("head boxes mirror around the frame when flipped", () => {
    const plain = SPRITE.head("idle", 0);
    const flipped = SPRITE.head("idle", 0, true);
    expect(flipped.cx).toBe(SPRITE.frameW - 1 - plain.cx);
    expect(flipped.top).toBe(plain.top);
  });

  it("clamps the frame index to the boxes it has", () => {
    const last = SPRITE.anims.idle.head.length - 1;
    expect(SPRITE.head("idle", 99)).toEqual(SPRITE.head("idle", last));
  });
});

describe("frameAt", () => {
  it("loops a looping pose and holds the last frame of a one-shot", () => {
    const { hang, jump } = SPRITE.anims;
    expect(hang.loop && !jump.loop).toBe(true);
    expect(frameAt("hang", (hang.frames * 1000) / hang.fps)).toBe(0);
    expect(frameAt("jump", 1e9)).toBe(jump.frames - 1);
  });
});

describe("holdStill (what Stay still freezes on its first frame)", () => {
  it("freezes the resting poses, the laptop included", () => {
    expect(holdStill("hang", true)).toBe(true);
    expect(holdStill("hang_laptop", true)).toBe(true);
  });

  it("never freezes anything when Stay still is off, or poses that aren't at rest", () => {
    expect(holdStill("hang", false)).toBe(false);
    expect(holdStill("idle", true)).toBe(false);
    expect(holdStill("swing", true)).toBe(false);
  });
});

describe("pose classes", () => {
  it("sleep and work are the poses on the web", () => {
    expect(isSleepAnim("hang_sleep")).toBe(true);
    expect(isSleepAnim("sleep")).toBe(false);
    expect(isWorkAnim("hang_laptop")).toBe(true);
    expect(isWorkAnim("work")).toBe(false);
  });
});
