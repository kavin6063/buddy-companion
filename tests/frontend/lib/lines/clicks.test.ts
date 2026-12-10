import { describe, expect, it } from "vitest";
import { clickAction, CLICKS, freshClicks, registerClick } from "@lib/lines/clicks";

describe("clicking the buddy", () => {
  it("five clicks in 6 s give one 'okay okay' line, then a 10 s cooldown", () => {
    let t = freshClicks();
    const many: boolean[] = [];
    for (let i = 0; i < 10; i++) {
      const r = registerClick(t, 1000 + i * 500);
      t = r.track;
      many.push(r.many);
    }
    expect(many.filter(Boolean)).toHaveLength(1);
    expect(many[4]).toBe(true);
    const after = registerClick({ times: [0, 1, 2, 3], manyUntil: CLICKS.manyCooldownMs + 1000 }, 5);
    expect(after.many).toBe(false);
  });
  it("slow clicks never add up", () => {
    let t = freshClicks();
    for (let i = 0; i < 10; i++) {
      const r = registerClick(t, i * 2000);
      t = r.track;
      expect(r.many).toBe(false);
    }
  });
});

describe("what a click does", () => {
  it("a single click gets a line, and the second click of a double opens the chat", () => {
    expect(clickAction({ many: false, sinceLast: 5000, chatOpen: false })).toBe("line");
    expect(clickAction({ many: false, sinceLast: CLICKS.doubleMs - 1, chatOpen: false })).toBe("open-chat");
    expect(clickAction({ many: false, sinceLast: CLICKS.doubleMs, chatOpen: false })).toBe("line");
  });
  it("a click while the chat is open closes it", () => {
    expect(clickAction({ many: false, sinceLast: 5000, chatOpen: true })).toBe("close-chat");
  });
  it("rapid pokes win over everything", () => {
    expect(clickAction({ many: true, sinceLast: 10, chatOpen: true })).toBe("many");
  });
});
