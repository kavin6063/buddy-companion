// Every keyboard shortcut in one place. Pure (no Tauri / DOM imports) so it can be unit-tested.
//
// A combo is the Tauri global-shortcut string ("CommandOrControl+Shift+M"), so the same value is registered
// system-wide for global shortcuts and matched against key events for in-window ones.

export type ShortcutScope = "global" | "chat";

export type ShortcutId =
  | "command_bar"
  | "voice_input"
  | "toggle_chat"
  | "stop_speaking"
  | "toggle_buddy"
  | "toggle_dnd"
  | "chat_close"
  | "chat_mic"
  | "chat_voice_replies";

export interface ShortcutDef {
  id: ShortcutId;
  label: string;
  hint: string;
  scope: ShortcutScope;
  /** "" = not set by default. */
  default: string;
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: "command_bar", scope: "global", label: "Open the command bar", hint: "Type a message or a /command from anywhere.", default: "CommandOrControl+Shift+Space" },
  { id: "voice_input", scope: "global", label: "Speak to Buddy", hint: "Opens the chat and starts listening. Press again to stop and send.", default: "CommandOrControl+Shift+M" },
  { id: "toggle_chat", scope: "global", label: "Open or close the chat", hint: "Shows the chat window next to Buddy, or hides it.", default: "" },
  { id: "stop_speaking", scope: "global", label: "Stop Buddy talking", hint: "Silences a voice reply that is being read aloud.", default: "" },
  { id: "toggle_buddy", scope: "global", label: "Hide or show Buddy", hint: "Same as “Hide / Show Buddy” in the menu bar.", default: "" },
  { id: "toggle_dnd", scope: "global", label: "Do Not Disturb on / off", hint: "Buddy naps and stays quiet; press again to wake it.", default: "CommandOrControl+Alt+D" },
  { id: "chat_close", scope: "chat", label: "Close the chat", hint: "Also cancels listening, or stops a voice reply, first.", default: "Escape" },
  { id: "chat_mic", scope: "chat", label: "Microphone on / off", hint: "Starts listening; press again to stop and send.", default: "Alt+M" },
  { id: "chat_voice_replies", scope: "chat", label: "Voice replies on / off", hint: "Switches reading replies aloud.", default: "Alt+V" },
];

/** Keys that always work and can't be changed; shown for reference. */
export const FIXED_KEYS: { keys: string; label: string }[] = [
  { keys: "Enter", label: "Send the message" },
  { keys: "Shift+Enter", label: "New line in the message" },
  { keys: "Escape", label: "Close the command bar, or cancel a form" },
];

export type ShortcutMap = Record<ShortcutId, string>;

const isShortcutId = (k: string): k is ShortcutId => SHORTCUTS.some((s) => s.id === k);
const defaultFor = (id: ShortcutId): string => SHORTCUTS.find((s) => s.id === id)?.default ?? "";

export const defaultShortcuts = (): ShortcutMap => ({
  command_bar: defaultFor("command_bar"),
  voice_input: defaultFor("voice_input"),
  toggle_chat: defaultFor("toggle_chat"),
  stop_speaking: defaultFor("stop_speaking"),
  toggle_buddy: defaultFor("toggle_buddy"),
  toggle_dnd: defaultFor("toggle_dnd"),
  chat_close: defaultFor("chat_close"),
  chat_mic: defaultFor("chat_mic"),
  chat_voice_replies: defaultFor("chat_voice_replies"),
});

/** Stored overrides: only what the user changed. "" means switched off. */
export type ShortcutOverrides = Partial<Record<ShortcutId, string>>;

export function parseOverrides(json: string | undefined): ShortcutOverrides {
  try {
    const v: unknown = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: ShortcutOverrides = {};
    for (const [k, val] of Object.entries(v)) if (isShortcutId(k) && typeof val === "string") out[k] = val;
    return out;
  } catch {
    return {};
  }
}

/** Defaults, then the old single `hotkey` setting for the command bar, then the user's overrides. */
export function resolveShortcuts(cfg: { shortcuts?: string; hotkey?: string }): ShortcutMap {
  const out = defaultShortcuts();
  if (cfg.hotkey) out.command_bar = cfg.hotkey;
  return { ...out, ...parseOverrides(cfg.shortcuts) };
}

// ---------- combos ----------

const MOD_ORDER: Record<string, number> = { CommandOrControl: 0, Control: 1, Alt: 2, Shift: 3 };

export interface Combo {
  mods: string[];
  key: string;
}

export function parseCombo(combo: string): Combo | null {
  const parts = combo
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const key = parts[parts.length - 1];
  const raw = parts.slice(0, -1).map((m) => normalizeMod(m));
  const mods = raw.filter((m): m is string => m !== null);
  if (mods.length !== raw.length) return null;
  return { mods: mods.sort((a, b) => MOD_ORDER[a] - MOD_ORDER[b]), key: normalizeKey(key) };
}

function normalizeMod(m: string): string | null {
  switch (m.toLowerCase()) {
    case "commandorcontrol":
    case "cmdorctrl":
    case "command":
    case "cmd":
    case "super":
    case "meta":
      return "CommandOrControl";
    case "control":
    case "ctrl":
      return "Control";
    case "alt":
    case "option":
      return "Alt";
    case "shift":
      return "Shift";
    default:
      return null;
  }
}

/** Letter / digit keys upper-cased, named keys in their canonical spelling. */
function normalizeKey(k: string): string {
  if (k.length === 1) return k.toUpperCase();
  const named: Record<string, string> = { esc: "Escape", return: "Enter", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", spacebar: "Space" };
  const lower = k.toLowerCase();
  if (named[lower]) return named[lower];
  if (/^digit\d$/i.test(k)) return k.slice(5);
  if (/^key[a-z]$/i.test(k)) return k.slice(3).toUpperCase();
  return k[0].toUpperCase() + k.slice(1);
}

/** Canonical text for a combo (stable order and spelling), or "" if it can't be read. */
export function normalizeCombo(combo: string): string {
  const c = parseCombo(combo);
  return c ? [...c.mods, c.key].join("+") : "";
}

const CODE_KEYS: Record<string, string> = {
  Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Escape: "Escape", Tab: "Tab", Backspace: "Backspace", Delete: "Delete",
  ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight",
  Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert",
  Minus: "Minus", Equal: "Equal", Comma: "Comma", Period: "Period", Slash: "Slash", Semicolon: "Semicolon",
  Quote: "Quote", BracketLeft: "BracketLeft", BracketRight: "BracketRight", Backslash: "Backslash", Backquote: "Backquote",
};

/** The physical key from a KeyboardEvent.code ("KeyM" → "M"); null for bare modifiers and unknown keys. */
export function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code.slice(6);
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  return CODE_KEYS[code] ?? null;
}

export interface KeyEventLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Builds a combo from a key press. Null while only modifiers are held. On a Mac ⌘ is "CommandOrControl" and ⌃ is "Control". */
export function comboFromEvent(e: KeyEventLike, isMac: boolean): string | null {
  const key = keyFromCode(e.code);
  if (!key) return null;
  const mods: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) mods.push("CommandOrControl");
  if (isMac && e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return [...mods, key].join("+");
}

/** Does this key press trigger `combo`? Modifiers must match exactly (Shift+M doesn't fire a plain M). */
export function matchesEvent(combo: string, e: KeyEventLike, isMac: boolean): boolean {
  const want = parseCombo(combo);
  const got = comboFromEvent(e, isMac);
  return !!want && !!got && normalizeCombo(got) === [...want.mods, want.key].join("+");
}

/** Mac-style glyphs for display: ["⌘", "⇧", "M"]. */
export function comboKeys(combo: string, isMac: boolean): string[] {
  const c = parseCombo(combo);
  if (!c) return [];
  const mod = (m: string) => (m === "CommandOrControl" ? (isMac ? "⌘" : "Ctrl") : m === "Control" ? (isMac ? "⌃" : "Ctrl") : m === "Alt" ? (isMac ? "⌥" : "Alt") : isMac ? "⇧" : "Shift");
  const names: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", Backspace: "⌫", Delete: "⌦", Enter: "↵", Minus: "-", Equal: "=", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", Backquote: "`", BracketLeft: "[", BracketRight: "]", Backslash: "\\" };
  return [...c.mods.map(mod), names[c.key] ?? c.key];
}

export const formatCombo = (combo: string, isMac: boolean) => comboKeys(combo, isMac).join(isMac ? "" : "+");

// ---------- checks ----------

/**
 * Global shortcuts take the key from every app, so they need a real modifier (Shift alone isn't one) or an F-key.
 * In-window shortcuts can be anything that isn't typing: a bare letter would fire while you type a message.
 * Returns an error sentence, or null when fine.
 */
export function validateCombo(combo: string, scope: ShortcutScope): string | null {
  const c = parseCombo(combo);
  if (!c) return "That isn't a key combination I understand.";
  const fkey = /^F\d+$/.test(c.key);
  const strong = c.mods.some((m) => m !== "Shift");
  if (scope === "global" && !strong && !fkey) return "Use ⌘, ⌃ or ⌥ with another key, so it doesn't steal normal typing in other apps.";
  if (scope === "chat" && !c.mods.length && !fkey && !["Escape", "Tab"].includes(c.key)) return "Add ⌘, ⌃ or ⌥, otherwise it would trigger while you type.";
  if (c.mods.length === 1 && c.mods[0] === "CommandOrControl" && ["Q", "W", "H", "Space", "Tab"].includes(c.key)) return "macOS already uses that one.";
  return null;
}

export interface Conflict {
  combo: string;
  ids: ShortcutId[];
}

/** Two shortcuts on the same keys (a global one also silently wins over an in-chat one). */
export function findConflicts(map: ShortcutMap): Conflict[] {
  const by = new Map<string, ShortcutId[]>();
  for (const s of SHORTCUTS) {
    const combo = normalizeCombo(map[s.id] ?? "");
    if (!combo) continue;
    by.set(combo, [...(by.get(combo) ?? []), s.id]);
  }
  return [...by.entries()].filter(([, ids]) => ids.length > 1).map(([combo, ids]) => ({ combo, ids }));
}

/** The other shortcut already using `combo`, if any. */
export function usedBy(map: ShortcutMap, combo: string, except: ShortcutId): ShortcutId | null {
  const want = normalizeCombo(combo);
  return SHORTCUTS.find((s) => s.id !== except && normalizeCombo(map[s.id] ?? "") === want && want !== "")?.id ?? null;
}

/**
 * Overrides to store for `map`: only the entries that differ from the defaults. While an older custom `hotkey`
 * setting exists the command bar is always stored, so choosing the default again isn't undone by that setting.
 */
export function toOverrides(map: ShortcutMap, legacyHotkey = ""): ShortcutOverrides {
  const defaults = defaultShortcuts();
  const out: ShortcutOverrides = {};
  for (const s of SHORTCUTS) if (normalizeCombo(map[s.id]) !== normalizeCombo(defaults[s.id])) out[s.id] = map[s.id];
  if (normalizeCombo(legacyHotkey) && normalizeCombo(legacyHotkey) !== normalizeCombo(defaults.command_bar)) out.command_bar ??= map.command_bar;
  return out;
}
