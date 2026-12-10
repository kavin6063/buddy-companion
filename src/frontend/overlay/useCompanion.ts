import { useCallback, useMemo, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { EVENTS } from "@shared/constants";
import type { Config } from "@shared/config";
import type { MoodController } from "@lib/mood/mood";
import type { SayPayload } from "@lib/main";
import type { DndMode } from "@lib/nudge/types";
import type { BuddyHandle, Rect } from "../components/character/PixelBuddy";
import type { SayText, Speech } from "./speech";
import { useNudges, type Nudges } from "./useNudges";
import { useSayListener, useSayRender } from "./useSayListener";
import { useDnd, type DndControls } from "./useDnd";
import { useSmallTalk } from "./useSmallTalk";
import { usePresence } from "./usePresence";
import { useBattery, type BatterySign } from "./useBattery";
import { replayBriefing, reportPresence } from "../services/companionClient";
import { useTauriRequest } from "./useTauriRequest";
import { useLook, type Burst } from "./useLook";
import { useAudio } from "./useAudio";
import { useMusic } from "./useMusic";
import { useMusicOffer } from "./useMusicOffer";
import { useWeather } from "./useWeather";
import { useWeatherPreview } from "./useWeatherPreview";
import { useMood, type MoodControls } from "./useMood";
import type { Look } from "../components/character/accessories/slots";

/** Everything the Tier 1 companion features need from the overlay; all stable (refs, setters, memoised callbacks). */
export interface CompanionDeps {
  moods: MoodController;
  buddy: RefObject<BuddyHandle | null>;
  cfgRef: RefObject<Config | null>;
  speechRef: RefObject<Speech | null>;
  fullscreen: RefObject<boolean>;
  /** A coding app is in front (reported to the backend as a yes/no for the Developer tab). */
  coding: RefObject<boolean>;
  charRect: RefObject<Rect>;
  sceneBusy: RefObject<boolean>;
  sayText: SayText;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
  setAnchor: Dispatch<SetStateAction<Rect>>;
  setChatOpen: Dispatch<SetStateAction<boolean>>;
  setPendingPrompt: Dispatch<SetStateAction<string | null>>;
  startScene: (p: SayPayload) => Promise<void>;
  /** Opens or closes the chat (double click on the buddy). */
  toggleChat: RefObject<() => void>;
  chatOpen: RefObject<boolean>;
  /** Filled here: the scene hook reports bubbles that time out. */
  onExpired: RefObject<((id: string) => void) | null>;
}

export interface Companion {
  nudges: Nudges;
  dnd: DndControls;
  /** Every click on the buddy: sleepy mumble, a line, or (double click) the chat. */
  onBuddyClick: () => void;
  /** Wearables and particles for PixelBuddy, the held value for the hand slot, and one-off bursts. */
  look: Look;
  holding: string | null;
  burst: Burst;
  /** Gentle mode (a low mood today) until this time, or null. */
  gentle: RefObject<number | null>;
}

/**
 * The buddy's own voice (PRD Tier 1): the nudge gatekeeper every unprompted line goes through, backend speech,
 * Do Not Disturb, small talk, the low-battery sign and the daily briefing. Overlay.tsx only composes this.
 */
export function useCompanion(d: CompanionDeps): Companion {
  const track = useRef<{ acted: (id: string) => void; dismissed: (id: string) => void } | null>(null);
  const dndMode = useRef<DndMode | null>(null);
  const sayRender = useSayRender({ ...d, track });
  const presentSign = useRef<BatterySign["present"]>(() => {});
  const presentCharged = useRef<BatterySign["acknowledge"]>(() => {});
  const presentMood = useRef<MoodControls["present"]>(() => {});
  const render = useCallback<typeof sayRender>((p, n) => (p.battery !== undefined ? presentSign.current(p, n) : p.charged !== undefined ? presentCharged.current(p, n) : p.moodPrompt ? presentMood.current(p, n) : sayRender(p, n)), [sayRender]);
  const nudges = useNudges({ speechRef: d.speechRef, fullscreen: d.fullscreen, coding: d.coding, render });
  track.current = nudges;
  d.onExpired.current = nudges.expired;
  useSayListener(nudges.request);
  const dnd = useDnd({ moods: d.moods, buddy: d.buddy, cfgRef: d.cfgRef, charRect: d.charRect, sayText: d.sayText, setSpeech: d.setSpeech, mode: dndMode });
  const talk = useSmallTalk({ cfgRef: d.cfgRef, speechRef: d.speechRef, buddy: d.buddy, sayText: d.sayText, poke: dnd.poke, toggleChat: () => d.toggleChat.current(), chatOpen: d.chatOpen });
  usePresence((reason) => {
    // the backend decides about the daily briefing, a "welcome back" line and the mood check-in
    void reportPresence(reason).catch((e) => console.error("presence report failed", e));
  });
  // tray "Briefing" item and /briefing typed elsewhere: shown again (the backend skips it while napping)
  useTauriRequest(EVENTS.briefingRequest, () => void replayBriefing().catch((e) => console.error("briefing replay failed", e)));
  const battery = useBattery({ moods: d.moods, buddy: d.buddy, nudges, sayText: d.sayText, setSpeech: d.setSpeech });
  presentSign.current = battery.present;
  presentCharged.current = battery.acknowledge;
  const { headphones } = useAudio({ buddy: d.buddy });
  const { music } = useMusic();
  useMusicOffer({ sayText: d.sayText, setSpeech: d.setSpeech });
  const wx = useWeather();
  const preview = useWeatherPreview(d.sayText);
  const weatherNow = preview ?? wx.look;
  const inputs = useMemo(
    () => ({ asleep: dnd.asleep, batterySign: battery.signUp, charging: battery.charging, headphones, music, weather: weatherNow }),
    [dnd.asleep, battery.signUp, battery.charging, headphones, music, weatherNow],
  );
  const { look, holding, burst, hearts } = useLook(inputs, d.buddy);
  const moodCtl = useMood({ buddy: d.buddy, nudges, sayText: d.sayText, setSpeech: d.setSpeech, hearts });
  presentMood.current = moodCtl.present;
  return useMemo(() => ({ nudges, dnd, onBuddyClick: talk.onClick, look, holding, burst, gentle: nudges.gentle }), [nudges, dnd, talk.onClick, look, holding, burst]);
}
