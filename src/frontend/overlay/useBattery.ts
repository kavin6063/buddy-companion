import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { z } from "zod";
import type { SayPayload } from "@lib/main";
import type { Nudge } from "@lib/nudge/types";
import { moodFor, type MoodController } from "@lib/mood/mood";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { playChime } from "../services/alarmSound";
import { onServerEvent } from "../services/socket";
import type { SayText, Speech } from "./speech";
import type { Nudges } from "./useNudges";

/** The sign stays big this long, then shrinks to the hand until charging (PRD §6.5). */
const SIGN_MS = 60_000;
/** How long the charging battery is held up after a plug-in. */
const CHARGING_MS = 4_000;
/** The soft "charged to" bubble goes away by itself after this. */
const CHARGED_BUBBLE_MS = 6_000;
/** Rung once when a warning is drawn: the short default notification clip. */
const WARNING_SOUND = "spider-notification";

const BatteryEvent = z.object({ event: z.enum(["plugged", "dismiss"]), line: z.string().optional() });

interface BatteryDeps {
  moods: MoodController;
  buddy: RefObject<BuddyHandle | null>;
  nudges: Nudges;
  sayText: SayText;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
}

export interface BatterySign {
  /** The "plug me in" sign is up (the hand slot: accessories/slots.ts). */
  signUp: boolean;
  /** The charger was just connected: the charging battery is held up for a few seconds. */
  charging: boolean;
  /** Draws a warning the gatekeeper let through: walk to bottom-centre waving the sign, a chime, with a bubble. */
  present(p: SayPayload, n: Nudge<SayPayload>): void;
  /** Draws the soft "charged to 80%" note: the charging battery waved where it hangs, a short bubble, no sound. */
  acknowledge(p: SayPayload, n: Nudge<SayPayload>): void;
}

/** Low Battery Sign (PRD §6), the drawing half: the Python backend polls pmset and decides; this shows the sign walk,
 * shrinks it to the hand, and celebrates a plug-in it announces (`battery`) by holding up a charging battery. */
export function useBattery({ moods, buddy, nudges, sayText, setSpeech }: BatteryDeps): BatterySign {
  const [signUp, setSignUp] = useState(false);
  const [charging, setCharging] = useState(false);
  const chargingTimer = useRef(0);
  const presented = useRef(false);
  const shrinkTimer = useRef(0);
  const nudgesRef = useRef(nudges);
  nudgesRef.current = nudges;

  /** Acknowledged or timed out: back home, still holding the sign until charging. */
  const minimize = useCallback(() => {
    window.clearTimeout(shrinkTimer.current);
    if (!presented.current) return;
    presented.current = false;
    void buddy.current?.leaveCorner();
  }, [buddy]);

  const present = useCallback(
    (p: SayPayload, n: Nudge<SayPayload>) => {
      setSignUp(true);
      if (!presented.current) void buddy.current?.napInCorner("bottom-center");
      presented.current = true;
      // one ring per warning; the sign waves in the raised hand (a hop would swap it for the happy face)
      playChime(WARNING_SOUND);
      setSpeech({ text: p.text, until: Date.now() + SIGN_MS, nudge: { id: n.id, priority: n.priority }, actions: [{ label: "Okay", onClick: () => (nudgesRef.current.acted(n.id), setSpeech(null), minimize()) }] });
      window.clearTimeout(shrinkTimer.current);
      shrinkTimer.current = window.setTimeout(minimize, SIGN_MS);
    },
    [buddy, setSpeech, minimize],
  );

  /** Holds the charging battery up for a few seconds (hearts come with it, useLook). */
  const holdCharging = useCallback(() => {
    setCharging(true);
    window.clearTimeout(chargingTimer.current);
    chargingTimer.current = window.setTimeout(() => setCharging(false), CHARGING_MS);
  }, []);

  const acknowledge = useCallback(
    (p: SayPayload, n: Nudge<SayPayload>) => {
      holdCharging();
      const done = () => (nudgesRef.current.acted(n.id), setSpeech(null));
      setSpeech({ text: p.text, until: Date.now() + CHARGED_BUBBLE_MS, nudge: { id: n.id, priority: n.priority }, actions: [{ label: "Okay", onClick: done }] });
    },
    [holdCharging, setSpeech],
  );

  // charging: the sign goes away (the backend already dropped any warning still waiting); a plug-in may also cheer
  useEffect(
    () =>
      onServerEvent<unknown>("battery", (raw) => {
        const r = BatteryEvent.safeParse(raw);
        if (!r.success) return console.warn("ignoring malformed battery event", raw);
        minimize();
        setSignUp(false);
        setSpeech((s) => (s?.nudge?.id.startsWith("bat-") ? null : s));
        if (r.data.event === "plugged" && r.data.line) {
          // every plug-in: the charging battery held up (with hearts, useLook), a happy face and a thank-you
          moods.apply(moodFor("power.plugged"));
          holdCharging();
          sayText(r.data.line, undefined, 3500);
        }
      }),
    [minimize, setSpeech, moods, sayText, holdCharging],
  );
  useEffect(() => () => window.clearTimeout(chargingTimer.current), []);

  return { signUp, charging, present, acknowledge };
}
