/** Shown in Settings → AI. The default chat model itself is `chat_model` in the settings defaults (@appconfig). */
export const SUGGESTED_MODELS = [{ name: "qwen3:4b-instruct", size: "2.5 GB", note: "Default: native tool calling, follows instructions" }];

export const DEFAULT_HOTKEY = "CommandOrControl+Shift+Space";

export const EVENTS = {
  buddy: "buddy:event", // automation bus (cross-window)
  say: "buddy:say", // make the character speak
  dataChanged: "buddy:data-changed",
  navigate: "navigate",
  cursor: "cursor",
  configChanged: "buddy:config-changed",
  resetPosition: "buddy:reset-position",
  voice: "buddy:voice", // speech-helper events (listening / partial / final / error)
  dnd: "buddy:dnd", // Do Not Disturb changed (DndChange in backend/dnd/state.ts; pushed by the Python backend)
  dndRequest: "buddy:dnd-request", // tray menu → overlay: "30" | "60" | "tomorrow" | "off" | "toggle"
  briefingRequest: "buddy:briefing-request", // replay the daily briefing (command bar, chat, tray)
  musicRequest: "buddy:music-request", // manual music mode: "on" | "off" | "toggle"
  moodRequest: "buddy:mood-request", // open the check-in ("ask") or log a score ("1".."5")
  weatherRequest: "buddy:weather-request", // say the current conditions
  weatherPreview: "buddy:weather-preview", // Settings → Weather → Preview: a ScenarioId, "all" or "stop"
} as const;

export const CHARACTER = {
  scale: 2,
  walkSpeed: 70, // px per second
  curiousRadius: 160,
  activeWindowPollMs: 1500,
  sleepCheckMs: 5000,
};

export const MEMORY = {
  shortTermTurns: 12,
  summarizeEvery: 20,
  recallTopK: 5,
};

export const SCHEDULER = {
  tickMs: 20_000,
  proactiveDefaultHours: 2,
};

export { WORK_APPS } from "./workApps";
