import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

/** Away at least this long before coming back counts (the backend decides what to say about it). */
const RETURN_AFTER_MS = 20 * 60_000;
const POLL_MS = 10_000;
/** Input within this many seconds means the user is at the Mac. */
const ACTIVE_S = 10;
/** Polls further apart than this mean the Mac slept (timers stop): treat waking as coming back. */
const RESUME_GAP_MS = 2 * 60_000;

export type ReturnReason = "idle" | "resume" | "launch";

/**
 * Notices the user coming back: first input after ≥ 20 min idle, or the Mac waking from sleep. Also fires once at
 * launch. This is how "first open of the day" is detected without lock/unlock observers.
 */
export function usePresence(onReturn: (reason: ReturnReason, awayMs: number) => void): void {
  const cb = useRef(onReturn);
  cb.current = onReturn;
  useEffect(() => {
    let away = false;
    let awaySince = 0;
    let last = Date.now();
    cb.current("launch", 0);
    const poll = async () => {
      const now = Date.now();
      const gap = now - last;
      last = now;
      let idleS: number;
      try {
        idleS = z.number().parse(await invoke("get_idle_seconds"));
      } catch (e) {
        console.warn("idle poll failed", e);
        return;
      }
      if (gap > RESUME_GAP_MS) {
        away = false;
        cb.current("resume", gap);
        return;
      }
      if (idleS * 1000 >= RETURN_AFTER_MS) {
        if (!away) awaySince = now - idleS * 1000;
        away = true;
      } else if (away && idleS < ACTIVE_S) {
        away = false;
        cb.current("idle", now - awaySince);
      }
    };
    const id = window.setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(id);
  }, []);
}
