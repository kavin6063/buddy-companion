import { useEffect, type RefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { BuddyEvent } from "@shared/types/recipe";
import type { DndMode } from "@lib/nudge/types";
import { playChime } from "../services/alarmSound";

const COALESCE_MS = 3000;
/** Short celebratory clip, played the moment a push lands (the backend's cheer line takes a second or two to write). */
const PUSH_SOUND = "hey-boyy";

/**
 * `git.pushed` (the backend tails the pre-push hook's inbox and publishes it) → the push sound. The cheerful line
 * itself comes from the backend as a reactive `say`; both stay quiet while the buddy naps in Do Not Disturb.
 */
export function useGitPush(dnd: RefObject<DndMode | null>): void {
  useEffect(() => {
    let last = 0;
    const un = listen<BuddyEvent>(EVENTS.buddy, (e) => {
      if (e.payload.type !== "git.pushed" || dnd.current) return;
      const now = Date.now();
      if (now - last < COALESCE_MS) return;
      last = now;
      playChime(PUSH_SOUND);
    });
    return () => void un.then((f) => f());
  }, [dnd]);
}
