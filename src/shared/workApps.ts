// Which frontmost apps count as "working" (the buddy then hangs there typing on a laptop). Pure, so it is unit tested.

export const WORK_APPS = [
  "Code", "Visual Studio Code", "Cursor", "Xcode", "Terminal", "iTerm2", "Warp", "Ghostty",
  "IntelliJ IDEA", "WebStorm", "PyCharm", "Android Studio", "Zed", "Sublime Text", "Nova", "Figma",
];

const KNOWN = WORK_APPS.map((a) => a.toLowerCase());

/**
 * True for a coding app, matched case-insensitively by its macOS app name. Channel builds count as their base app
 * ("Code - Insiders", "Cursor Nightly", "Zed Preview"), but only on a word boundary, so "Codex" is not "Code".
 */
export function isWorkApp(appName: string): boolean {
  const name = appName.trim().toLowerCase();
  if (!name) return false;
  return KNOWN.some((app) => name === app || (name.startsWith(app) && /^[\s\-–(]/.test(name.slice(app.length))));
}
