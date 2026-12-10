import { useEffect, type RefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { BuddyEvent } from "@shared/types/recipe";
import { moodFor, PRIORITY, type MoodController } from "@lib/mood/mood";
import { HANG_MOOD } from "../components/character/moodAnims";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { useVoice } from "../services/voice";

/** Feeds the mood controller (talking, automation events) and pushes the winning mood to the character. */
export function useMoodFeed(moods: MoodController, buddy: RefObject<BuddyHandle | null>): void {
  // mouth moves while the buddy is talking
  useEffect(
    () =>
      useVoice.subscribe((s, prev) => {
        if (s.speaking === prev.speaking) return;
        moods.apply(s.speaking ? { push: { mood: "talk", ms: 5 * 60_000, priority: PRIORITY.chat, source: "say" } } : { clear: ["say"] });
      }),
    [moods],
  );

  // automation bus (task/habit/focus events from any window) → expressions
  useEffect(() => {
    const un = listen<BuddyEvent>(EVENTS.buddy, (e) => moods.apply(moodFor(e.payload.type, e.payload.payload)));
    return () => void un.then((f) => f());
  }, [moods]);

  // push the winning mood to the character a few times a second (cheap: PixelBuddy only re-renders on change)
  useEffect(() => {
    const t = setInterval(() => buddy.current?.setMood(HANG_MOOD[moods.current()]), 250);
    return () => clearInterval(t);
  }, [moods, buddy]);
}
