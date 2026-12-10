import { describe, expect, it } from "vitest";
import {
  comboFromEvent,
  comboKeys,
  defaultShortcuts,
  findConflicts,
  formatCombo,
  matchesEvent,
  normalizeCombo,
  parseOverrides,
  resolveShortcuts,
  toOverrides,
  usedBy,
  validateCombo,
  type KeyEventLike,
} from "@shared/shortcuts";

const ev = (code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe("combos", () => {
  it("normalises spelling and modifier order", () => {
    expect(normalizeCombo("shift+cmd+m")).toBe("CommandOrControl+Shift+M");
    expect(normalizeCombo("Option+KeyV")).toBe("Alt+V");
    expect(normalizeCombo("ctrl+esc")).toBe("Control+Escape");
    expect(normalizeCombo("Hyper+M")).toBe("");
  });
  it("builds a combo from a key press (⌘ is CommandOrControl on a Mac, Ctrl elsewhere)", () => {
    expect(comboFromEvent(ev("KeyM", { metaKey: true, shiftKey: true }), true)).toBe("CommandOrControl+Shift+M");
    expect(comboFromEvent(ev("KeyM", { ctrlKey: true }), true)).toBe("Control+M");
    expect(comboFromEvent(ev("KeyM", { ctrlKey: true }), false)).toBe("CommandOrControl+M");
    expect(comboFromEvent(ev("Digit5", { altKey: true }), true)).toBe("Alt+5");
    expect(comboFromEvent(ev("F5"), true)).toBe("F5");
    expect(comboFromEvent(ev("MetaLeft", { metaKey: true }), true)).toBeNull(); // only a modifier so far
  });
  it("matches exactly: extra or missing modifiers don't fire", () => {
    expect(matchesEvent("Alt+M", ev("KeyM", { altKey: true }), true)).toBe(true);
    expect(matchesEvent("Alt+M", ev("KeyM", { altKey: true, shiftKey: true }), true)).toBe(false);
    expect(matchesEvent("Alt+M", ev("KeyM"), true)).toBe(false);
    expect(matchesEvent("Escape", ev("Escape"), true)).toBe(true);
    expect(matchesEvent("CommandOrControl+Shift+Space", ev("Space", { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matchesEvent("", ev("KeyM"), true)).toBe(false);
  });
  it("shows Mac glyphs or Ctrl+ names", () => {
    expect(formatCombo("CommandOrControl+Shift+M", true)).toBe("⌘⇧M");
    expect(formatCombo("CommandOrControl+Shift+M", false)).toBe("Ctrl+Shift+M");
    expect(comboKeys("Alt+ArrowUp", true)).toEqual(["⌥", "↑"]);
    expect(comboKeys("Escape", true)).toEqual(["Esc"]);
  });
});

describe("validation", () => {
  it("global shortcuts need a real modifier or an F-key", () => {
    expect(validateCombo("M", "global")).toMatch(/⌘/);
    expect(validateCombo("Shift+M", "global")).toMatch(/⌘/);
    expect(validateCombo("Alt+M", "global")).toBeNull();
    expect(validateCombo("F5", "global")).toBeNull();
    expect(validateCombo("CommandOrControl+Q", "global")).toMatch(/macOS/);
    expect(validateCombo("nonsense+", "global")).not.toBeNull();
  });
  it("chat shortcuts can't be plain typing", () => {
    expect(validateCombo("M", "chat")).toMatch(/type/);
    expect(validateCombo("Escape", "chat")).toBeNull();
    expect(validateCombo("Alt+M", "chat")).toBeNull();
  });
  it("finds two shortcuts on the same keys", () => {
    const map = { ...defaultShortcuts(), chat_mic: "CommandOrControl+Shift+M" };
    expect(findConflicts(map)).toEqual([{ combo: "CommandOrControl+Shift+M", ids: ["voice_input", "chat_mic"] }]);
    expect(findConflicts(defaultShortcuts())).toEqual([]);
    expect(usedBy(map, "shift+cmd+m", "chat_voice_replies")).toBe("voice_input");
    expect(usedBy(map, "", "chat_mic")).toBeNull();
  });
});

describe("saved shortcuts", () => {
  it("starts from the defaults", () => {
    expect(resolveShortcuts({}).command_bar).toBe("CommandOrControl+Shift+Space");
    expect(resolveShortcuts({}).toggle_chat).toBe("");
  });
  it("keeps the older single hotkey setting for the command bar", () => {
    expect(resolveShortcuts({ hotkey: "Alt+Space" }).command_bar).toBe("Alt+Space");
    // …but an explicit override wins
    expect(resolveShortcuts({ hotkey: "Alt+Space", shortcuts: '{"command_bar":"F6"}' }).command_bar).toBe("F6");
  });
  it("an empty string turns a shortcut off", () => {
    expect(resolveShortcuts({ shortcuts: '{"voice_input":""}' }).voice_input).toBe("");
  });
  it("ignores junk", () => {
    expect(parseOverrides("not json")).toEqual({});
    expect(parseOverrides('{"bogus":"X","chat_mic":5,"chat_close":"Escape"}')).toEqual({ chat_close: "Escape" });
    expect(parseOverrides("[]")).toEqual({});
  });
  it("stores only what differs from the defaults", () => {
    const map = { ...defaultShortcuts(), toggle_buddy: "F6", voice_input: "" };
    expect(toOverrides(map)).toEqual({ toggle_buddy: "F6", voice_input: "" });
    expect(toOverrides(defaultShortcuts())).toEqual({});
  });
  it("keeps the command bar explicit while an older custom hotkey exists", () => {
    expect(toOverrides(defaultShortcuts(), "Alt+Space")).toEqual({ command_bar: "CommandOrControl+Shift+Space" });
    expect(toOverrides(defaultShortcuts(), "CommandOrControl+Shift+Space")).toEqual({});
  });
});
