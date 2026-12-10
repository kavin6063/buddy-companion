import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { SHORTCUTS, resolveShortcuts, type ShortcutId } from "@shared/shortcuts";
import type { Config } from "@shared/config";
import type { Rect } from "../components/character/PixelBuddy";
import { stopSpeaking } from "../services/voice";
import { dnd } from "../services/api";
import type { SayText } from "./speech";

/** The overlay state the shortcuts drive; all stable (React setters and refs). */
export interface ShortcutTargets {
  setCmdOpen: Dispatch<SetStateAction<boolean>>;
  setChatOpen: Dispatch<SetStateAction<boolean>>;
  setMicRequest: Dispatch<SetStateAction<boolean>>;
  setAnchor: Dispatch<SetStateAction<Rect>>;
  charRect: RefObject<Rect>;
}

/** Registers the global hotkeys (command bar, voice, chat, stop speaking, show/hide) whenever their config changes. */
export function useGlobalShortcuts(cfg: Config | null, sayText: SayText, { setCmdOpen, setChatOpen, setMicRequest, setAnchor, charRect }: ShortcutTargets): void {
  // the only config the shortcuts read (Config values are always strings once loaded)
  const hotkey = cfg?.hotkey;
  const shortcuts = cfg?.shortcuts;
  useEffect(() => {
    if (hotkey === undefined || shortcuts === undefined) return;
    let cancelled = false;
    (async () => {
      await unregisterAll().catch(() => {});
      if (cancelled) return;
      const map = resolveShortcuts({ hotkey, shortcuts });
      const actions: Partial<Record<ShortcutId, () => void>> = {
        command_bar: () => setCmdOpen((o) => !o),
        // open the chat and listen (again: stop and send)
        voice_input: () => {
          setCmdOpen(false);
          setAnchor({ ...charRect.current });
          setChatOpen(true);
          setMicRequest(true);
        },
        toggle_chat: () => {
          setCmdOpen(false);
          setAnchor({ ...charRect.current });
          setChatOpen((o) => !o);
        },
        stop_speaking: () => stopSpeaking(),
        toggle_dnd: () => void dnd.toggleDnd("hotkey").catch((e) => sayText(`Do Not Disturb failed: ${String(e)}`)),
        toggle_buddy: () => {
          const w = getCurrentWindow();
          void w.isVisible().then((v) => (v ? w.hide() : w.show()));
        },
      };
      const taken = new Set<string>();
      for (const def of SHORTCUTS.filter((s) => s.scope === "global")) {
        const combo = map[def.id];
        if (!combo || cancelled) continue;
        if (taken.has(combo)) {
          sayText(`“${def.label}” uses ${combo}, which another shortcut already has. Change one in Settings → Shortcuts.`, undefined, 12000);
          continue;
        }
        taken.add(combo);
        await register(combo, (e) => {
          if (e.state === "Pressed") actions[def.id]?.();
        }).catch((err) =>
          // in `tauri dev` the installed app usually owns the same hotkeys already: that's expected, not worth a bubble
          import.meta.env.DEV ? console.warn(`hotkey ${combo} is taken (the installed Buddy?)`, err) : sayText(`Couldn't register “${def.label}” (${combo}): ${String(err)}`, undefined, 12000),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hotkey, shortcuts, sayText, setCmdOpen, setChatOpen, setMicRequest, setAnchor, charRect]);
}
