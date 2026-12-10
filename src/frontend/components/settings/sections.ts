export type SectionId =
  | "set-buddy" | "set-look" | "set-talk" | "set-dnd" | "set-briefing" | "set-battery" | "set-audio" | "set-weather" | "set-mood" | "set-ai" | "set-voice" | "set-sounds"
  | "set-shortcuts" | "set-memory" | "set-data";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "set-buddy", label: "Buddy" },
  { id: "set-look", label: "Look" },
  { id: "set-talk", label: "Small talk" },
  { id: "set-dnd", label: "Do Not Disturb" },
  { id: "set-briefing", label: "Briefing" },
  { id: "set-battery", label: "Battery" },
  { id: "set-audio", label: "Audio" },
  { id: "set-weather", label: "Weather" },
  { id: "set-mood", label: "Mood" },
  { id: "set-ai", label: "AI" },
  { id: "set-voice", label: "Voice" },
  { id: "set-sounds", label: "Sounds" },
  { id: "set-shortcuts", label: "Shortcuts" },
  { id: "set-memory", label: "Memory" },
  { id: "set-data", label: "Data" },
];

export const TAB_KEY = "buddy.settings.tab";

/** Last tab opened this session (so coming back from another page restores it); a fresh launch starts on Buddy. */
export function initialTab(): SectionId {
  try {
    const saved = sessionStorage.getItem(TAB_KEY);
    const known = SECTIONS.find((s) => s.id === saved);
    if (known) return known.id;
  } catch {
    /* storage can be unavailable */
  }
  return "set-buddy";
}

/** Makes the Settings page open on this tab the next time it mounts (e.g. right before navigating to it). */
export function openTabNext(id: SectionId): void {
  try {
    sessionStorage.setItem(TAB_KEY, id);
  } catch {
    /* storage can be unavailable; Settings then opens on its default tab */
  }
}
