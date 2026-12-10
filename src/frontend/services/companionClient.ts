// Do Not Disturb, the buddy's slash commands and presence over HTTP: the Python backend owns them.
import type { DndChange, DndState } from "@lib/dnd/state";
import { req } from "@lib/net/sidecar";

export const dnd = {
  loadDnd: (): Promise<DndState | null> => req<DndState | null>("GET", "/dnd"),
  endDnd: (endedBy: "manual" | "hotkey" | "tray" | "command" | "menu" | "expiry"): Promise<DndChange | null> =>
    req<DndChange | null>("POST", "/dnd/end", { ended_by: endedBy === "expiry" ? "manual" : endedBy }),
  toggleDnd: (source: "tray" | "hotkey" | "menu"): Promise<DndChange | null> => req<DndChange | null>("POST", "/dnd/toggle", { source }),
  dndPreset: (preset: "30" | "60" | "tomorrow"): Promise<DndChange> => req<DndChange>("POST", "/dnd/preset", { preset }),
};

export interface QuickReply {
  text: string;
  /** The buddy already says it (DND changes are announced by the buddy itself). */
  announced: boolean;
}

export const quick = {
  /** A buddy slash command (/shh for 1 hour, /wake, /briefing, /music off, /mood 4, /weather), run at once; null when it isn't one. */
  runSlash: (line: string): Promise<QuickReply | null> => req<QuickReply | null>("POST", "/quick", { text: line }),
};

/** The user came back (launch, wake, input after a break): the backend decides about the briefing and a hello. */
export async function reportPresence(reason: "launch" | "idle" | "resume"): Promise<void> {
  await req("POST", "/presence", { reason });
}

export const replayBriefing = (): Promise<void> => req("POST", "/briefing/replay");
export const briefingShownToday = async (): Promise<boolean> => (await req<{ shown: boolean }>("GET", "/briefing/shown-today")).shown;
