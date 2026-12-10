/** macOS gets ⌘/⌥ glyphs and ⌘ as the main modifier; elsewhere it's Ctrl. */
export const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
