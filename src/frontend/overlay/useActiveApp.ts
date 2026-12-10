import { useEffect, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { CHARACTER } from "@shared/constants";
import { isWorkApp } from "@shared/workApps";
import { moodFor, type MoodController } from "@lib/mood/mood";

/** `get_active_window` (src-tauri/src/lib.rs): null while Buddy's own window is in front. */
const ActiveWindow = z.object({ app_name: z.string(), w: z.number(), h: z.number() }).nullable();

/** A window covering the whole display (native fullscreen, a presentation, a fullscreen video). */
export const coversScreen = (w: number, h: number, screenW: number, screenH: number): boolean => w >= screenW - 1 && h >= screenH - 1;

/**
 * Watches the frontmost app: while it is a coding app the buddy hangs there typing on a laptop (the lowest-priority
 * mood, so chat, events and dozing off still win). Clicking the buddy itself keeps whatever it was doing.
 * Returns whether the frontmost window is fullscreen (for the nudge gatekeeper) and whether it is a coding app (for the
 * Developer tab's coding time: only this yes/no leaves the webview, never the app's name).
 */
export function useActiveApp(moods: MoodController): { fullscreen: RefObject<boolean>; coding: RefObject<boolean> } {
  const fullscreen = useRef(false);
  const coding = useRef(false);
  useEffect(() => {
    let working: boolean | null = null;
    let warned = false;
    const poll = async () => {
      try {
        const win = ActiveWindow.parse(await invoke("get_active_window"));
        if (!win) {
          coding.current = false; // Buddy itself is in front: not coding right now
          return;
        }
        fullscreen.current = coversScreen(win.w, win.h, window.screen.width, window.screen.height);
        const now = isWorkApp(win.app_name);
        coding.current = now;
        if (now === working) return;
        working = now;
        moods.apply(moodFor(now ? "app.work" : "app.other"));
      } catch (e) {
        // the overlay keeps working without it; say why once instead of on every poll
        if (!warned) console.warn("active-window poll failed:", e);
        warned = true;
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), CHARACTER.activeWindowPollMs);
    return () => {
      clearInterval(id);
      coding.current = false;
      moods.apply(moodFor("app.other"));
    };
  }, [moods]);
  return { fullscreen, coding };
}
