import { useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Config } from "@shared/config";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { dnd, openDashboard } from "../services/api";
import { savePref } from "../services/storage";
import type { SayText } from "./speech";

interface MenuDeps {
  /** Do Not Disturb is on (the menu offers to wake instead). */
  napping: boolean;
  idle: boolean;
  play: boolean;
  roam: boolean;
  setCfg: Dispatch<SetStateAction<Config | null>>;
  cfgRef: RefObject<Config | null>;
  buddy: RefObject<BuddyHandle | null>;
  openChat: () => void;
  sayText: SayText;
}

/** The buddy's right-click menu (idle, swinging, play mode, reset, Do Not Disturb, chat, dashboard, hide); returns the function that shows it. */
export function useBuddyMenu({ napping, idle, play, roam, setCfg, cfgRef, buddy, openChat, sayText }: MenuDeps): () => Promise<void> {
  const idleRef = useRef(idle);
  idleRef.current = idle;
  const roamRef = useRef(roam);
  roamRef.current = roam;
  const playRef = useRef(play);
  playRef.current = play;
  const nappingRef = useRef(napping);
  nappingRef.current = napping;

  const setPlay = (v: boolean) => {
    setCfg((c) => (c ? { ...c, play_mode: v ? "yes" : "no" } : c));
    void savePref("play_mode", v ? "yes" : "no");
  };
  const setIdle = (v: boolean) => {
    setCfg((c) => (c ? { ...c, buddy_idle: v ? "yes" : "no" } : c));
    void savePref("buddy_idle", v ? "yes" : "no");
  };
  const setRoam = (v: boolean) => {
    setCfg((c) => (c ? { ...c, buddy_roam: v ? "yes" : "no", ...(v ? { buddy_idle: "no" } : {}) } : c));
    void savePref("buddy_roam", v ? "yes" : "no");
    if (v) void savePref("buddy_idle", "no");
  };
  return async () => {
    try {
      const menu = await Menu.new({
        items: [
          await CheckMenuItem.new({ text: "Stay still (idle)", checked: idleRef.current, action: () => setIdle(!idleRef.current) }),
          await CheckMenuItem.new({ text: "Swing across the screen", checked: roamRef.current && !idleRef.current, action: () => setRoam(!roamRef.current) }),
          await CheckMenuItem.new({ text: "Play mode (stretch & let go)", checked: playRef.current, action: () => setPlay(!playRef.current) }),
          await MenuItem.new({ text: "Back to top centre", action: () => buddy.current?.resetPosition() }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await MenuItem.new({
            text: nappingRef.current ? "Wake up (end Do Not Disturb)" : "Do Not Disturb (shh)",
            action: () => void dnd.toggleDnd("menu").catch((e) => sayText(`Do Not Disturb failed: ${String(e)}`)),
          }),
          await MenuItem.new({ text: `Chat with ${cfgRef.current?.buddy_name ?? "Buddy"}`, action: () => openChat() }),
          await MenuItem.new({ text: "Open dashboard", action: () => void openDashboard() }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await MenuItem.new({ text: "Hide buddy (show again from the menu bar)", action: () => void getCurrentWindow().hide() }),
        ],
      });
      await menu.popup();
    } catch (e) {
      sayText(`Menu error: ${String(e)}`);
    }
  };
}
