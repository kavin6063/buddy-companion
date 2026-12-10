import { useEffect, useRef, type RefObject } from "react";
import type { Config } from "@shared/config";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { sheetHasAnim, type Suit } from "../components/character/SpriteAnimations";

interface TraverseDeps {
  cfg: Config | null;
  suit: Suit;
  buddy: RefObject<BuddyHandle | null>;
  sceneBusy: RefObject<boolean>;
  /** The buddy is asleep: no bursts until it wakes. */
  asleep: RefObject<boolean>;
  /** A chat, command bar or speech bubble is up: they're placed next to the buddy, so it must hold still. */
  quiet: boolean;
  /** Gentle mode (a low mood today) until this time: no bursts, the buddy stays calm and close. */
  gentle?: RefObject<number | null>;
}

/** First burst after launch, then a rest between bursts (ms); retry sooner when something was in the way. */
export const ROAM = { firstMs: 8000, restMin: 20000, restMax: 90000, retryMs: 6000 };

/**
 * Schedules the screen-wide swinging bursts ("Swing across the screen"): one shortly after launch, then one every
 * 20-90 s while nothing else needs the buddy. Anything that pops up beside the buddy cuts a burst short.
 */
export function useTraverse({ cfg, suit, buddy, sceneBusy, asleep, quiet, gentle }: TraverseDeps): void {
  const enabled = cfg?.buddy_roam === "yes" && cfg?.buddy_idle !== "yes";
  const quietRef = useRef(quiet);
  quietRef.current = quiet;

  useEffect(() => {
    if (quiet) buddy.current?.stopTraverse();
  }, [quiet, buddy]);

  useEffect(() => {
    if (!enabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let alive = true;
    let timer = 0;
    const stop = () => buddy.current?.stopTraverse();
    const schedule = (ms: number) => {
      timer = window.setTimeout(() => void run(), ms);
    };
    const run = async () => {
      if (!alive) return;
      const calm = gentle?.current != null && gentle.current > Date.now();
      if (quietRef.current || sceneBusy.current || asleep.current || calm || !sheetHasAnim("swing", suit)) return schedule(ROAM.retryMs);
      await buddy.current?.startTraverse();
      if (alive) schedule(ROAM.restMin + Math.random() * (ROAM.restMax - ROAM.restMin));
    };
    schedule(ROAM.firstMs);
    return () => {
      alive = false;
      clearTimeout(timer);
      stop();
    };
  }, [enabled, suit, buddy, sceneBusy, asleep, gentle]);
}
