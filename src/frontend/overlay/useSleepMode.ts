import { useCallback, useEffect, useRef, type RefObject } from "react";
import { CHARACTER } from "@shared/constants";
import { moodFor, type MoodController } from "@lib/mood/mood";
import { shouldSleep, sleepTimeoutMs } from "@lib/mood/sleep";
import type { Config } from "@shared/config";
import type { BuddyHandle } from "../components/character/PixelBuddy";

interface SleepDeps {
  moods: MoodController;
  cfg: Config | null;
  buddy: RefObject<BuddyHandle | null>;
  /** A reminder scene is playing: it never changes the sleep state, only the animation shown. */
  sceneBusy: RefObject<boolean>;
}

/**
 * The buddy falls asleep after `sleep_after_min` minutes without being clicked, tapped or dragged (never system-wide
 * input, so it also dozes while you code). Reminders, speech and scenes are not interactions: they draw over the
 * sleepy mood (higher priority) and the buddy drops back to sleep when they end. Returns `touch`, the interaction mark.
 */
export function useSleepMode({ moods, cfg, buddy, sceneBusy }: SleepDeps): { touch: () => void; asleep: RefObject<boolean> } {
  const timeout = sleepTimeoutMs(cfg?.sleep_after_min);
  const last = useRef(Date.now());
  const asleep = useRef(false);
  const timeoutRef = useRef(timeout);
  timeoutRef.current = timeout;

  const evaluate = useCallback(() => {
    if (sceneBusy.current) return; // hold the state steady until the scene is over
    const sleep = shouldSleep({ now: Date.now(), lastInteraction: last.current, timeoutMs: timeoutRef.current });
    if (sleep === asleep.current) return;
    asleep.current = sleep;
    if (sleep) buddy.current?.stopTraverse(); // stop swinging first, then nod off
    moods.apply(moodFor(sleep ? "user.idle" : "user.back"));
  }, [moods, buddy, sceneBusy]);

  const touch = useCallback(() => {
    last.current = Date.now();
    evaluate();
  }, [evaluate]);

  useEffect(() => {
    const t = setInterval(evaluate, CHARACTER.sleepCheckMs);
    return () => clearInterval(t);
  }, [evaluate]);

  // changing the setting (e.g. to Off) takes effect right away
  useEffect(evaluate, [timeout, evaluate]);

  return { touch, asleep };
}
