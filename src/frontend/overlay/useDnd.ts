import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import type { Config } from "@shared/config";
import type { DndChange, DndMode, DndState } from "@lib/dnd/state";
import { moodFor, type MoodController } from "@lib/mood/mood";
import type { BuddyHandle, Corner, Rect } from "../components/character/PixelBuddy";
import { dnd, lines } from "../services/api";
import type { SayText, Speech } from "./speech";
import { onServerEvent } from "../services/socket";

const TrayRequest = z.enum(["30", "60", "tomorrow", "off", "toggle"]);

interface DndDeps {
  moods: MoodController;
  buddy: RefObject<BuddyHandle | null>;
  cfgRef: RefObject<Config | null>;
  charRect: RefObject<Rect>;
  sayText: SayText;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
  /** Written here (the backend's gatekeeper keeps its own copy); read by overlay features. */
  mode: RefObject<DndMode | null>;
}

export interface DndControls {
  /** The current mode (null = awake), for the gatekeeper. */
  mode: RefObject<DndMode | null>;
  asleep: boolean;
  /** A click on the sleeping buddy: a sleepy mumble and "Wake me up?" (never wakes by itself). False when awake. */
  poke(): boolean;
}

/** The nap corner: the configured one, or the side the buddy is already closer to. */
function cornerFor(cfg: Config | null, r: Rect): Corner {
  if (cfg?.dnd_sleep_corner === "bottom-left" || cfg?.dnd_sleep_corner === "bottom-right") return cfg.dnd_sleep_corner;
  return r.x + r.w / 2 < window.innerWidth / 2 ? "bottom-left" : "bottom-right";
}

/** Do Not Disturb in the overlay: the sleep pose in a corner, the tray badge and wake-up chips. The state, its expiry
 * and what it does to queued lines belong to the Python backend, which pushes every change (`dnd`). */
export function useDnd({ moods, buddy, cfgRef, charRect, sayText, setSpeech, mode }: DndDeps): DndControls {
  const state = useRef<DndState | null>(null);
  const [asleep, setAsleep] = useState(false);

  const apply = useCallback(
    (next: DndState | null, line: string) => {
      const wasOn = !!state.current;
      state.current = next;
      mode.current = next?.mode ?? null;
      setAsleep(!!next);
      invoke("set_tray_dnd", { on: !!next }).catch((e) => console.warn("tray DND badge failed", e));
      if (next && !wasOn) {
        setSpeech(null);
        moods.apply(moodFor("dnd.on"));
        buddy.current?.stopTraverse();
        void buddy.current?.napInCorner(cornerFor(cfgRef.current, charRect.current));
      } else if (!next && wasOn) {
        moods.apply(moodFor("dnd.off"));
        void buddy.current?.leaveCorner();
      }
      if (line) sayText(line, undefined, 3500);
    },
    [moods, buddy, cfgRef, charRect, sayText, setSpeech, mode],
  );

  // restore on launch (asleep, no greeting); then follow every change the backend announces
  useEffect(() => {
    dnd.loadDnd().then((s) => s && apply(s, "")).catch((e) => console.error("loading DND failed", e));
    return onServerEvent<DndChange>("dnd", (c) => apply(c.state, c.line));
  }, [apply]);

  // tray submenu
  useEffect(() => {
    const un = listen<unknown>(EVENTS.dndRequest, (e) => {
      const r = TrayRequest.safeParse(e.payload);
      if (!r.success) return console.warn("ignoring malformed DND request", e.payload);
      const run = r.data === "off" ? dnd.endDnd("tray") : r.data === "toggle" ? dnd.toggleDnd("tray") : dnd.dndPreset(r.data);
      run.catch((err) => sayText(`Do Not Disturb failed: ${String(err)}`));
    });
    return () => void un.then((f) => f());
  }, [sayText]);

  const poke = useCallback(() => {
    if (!state.current) return false;
    const c = cfgRef.current;
    const mumble = lines.lineText("dnd.sleep-poke", { name: c?.user_name ?? "", buddy: c?.buddy_name ?? "" }, "Zzz...");
    sayText(`${mumble} Wake me up?`, [
      { label: "Wake up", onClick: () => void dnd.endDnd("manual") },
      { label: "Keep sleeping", onClick: () => setSpeech(null) },
    ], 8000);
    return true;
  }, [cfgRef, sayText, setSpeech]);

  return useMemo(() => ({ mode, asleep, poke }), [mode, asleep, poke]);
}
