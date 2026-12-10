import { useCallback, useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { SayPayload } from "@lib/main";
import type { Nudge } from "@lib/nudge/types";
import { moodFor, moodForSay, type MoodController } from "@lib/mood/mood";
import type { Rect } from "../components/character/PixelBuddy";
import { I } from "../components/ui";
import { mutate, notify, openDashboard } from "../services/api";
import { SCENE_BUTTONS, sceneEffect } from "../services/sceneActions";
import { onServerEvent } from "../services/socket";
import type { Speech, SpeechAction } from "./speech";

/** What the say renderer touches; all stable (refs, React setters, memoised callbacks). */
export interface SayDeps {
  moods: MoodController;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
  setAnchor: Dispatch<SetStateAction<Rect>>;
  setChatOpen: Dispatch<SetStateAction<boolean>>;
  setPendingPrompt: Dispatch<SetStateAction<string | null>>;
  charRect: RefObject<Rect>;
  sceneBusy: RefObject<boolean>;
  startScene: (p: SayPayload) => Promise<void>;
  /** Feedback to the gatekeeper when the user presses a shown nudge's button. */
  track: RefObject<{ acted: (id: string) => void; dismissed: (id: string) => void } | null>;
}

/** Bubble time: chatter scales with length (PRD §3.8), important lines stay 10 s, anything with buttons 30 s. */
export function speechMs(text: string, priority: number | undefined, hasActions: boolean): number {
  if (hasActions) return 30_000;
  if (priority === 1) return 10_000;
  if (priority === 3) return Math.min(6000, Math.max(1800, 60 * text.length));
  return 9000;
}

/** Draws backend speech (reminders, recipes, proactivity, briefing): a scene, or a bubble with the right buttons. */
export function useSayRender({ moods, setSpeech, setAnchor, setChatOpen, setPendingPrompt, charRect, sceneBusy, startScene, track }: SayDeps): (p: SayPayload, n: Nudge<SayPayload>) => void {
  return useCallback(
    (p: SayPayload, n: Nudge<SayPayload>) => {
      if (p.scene && p.kind && (p.occurrenceId || p.preview)) {
        void startScene(p);
        return;
      }
      if (sceneBusy.current) return; // don't interrupt a reminder scene
      moods.apply(moodForSay(p.mood));
      const actions: SpeechAction[] = [];
      if (p.occurrenceId && p.kind) {
        // the same buttons and answers as the scene for this kind (Done / Remind me again / Pause …)
        const id = p.occurrenceId;
        for (const b of SCENE_BUTTONS[p.kind]) {
          if (b.result === "dismiss") continue;
          actions.push({
            label: b.label,
            icon: b.icon,
            onClick: () => void mutate(sceneEffect(b.result, id)).then(() => (b.result === "done" && moods.apply(moodFor("task.completed")), setSpeech(null))),
          });
        }
      }
      if (p.reply) {
        actions.push({ label: "Reply", icon: I.reply, onClick: () => (setSpeech(null), setAnchor({ ...charRect.current }), setChatOpen(true)) });
      }
      if (p.suggestion?.accept) {
        const accept = p.suggestion.accept;
        actions.push({ label: "Sure", onClick: () => (setSpeech(null), setPendingPrompt(accept), setChatOpen(true)) });
        actions.push({ label: "Not now", dismiss: true, onClick: () => setSpeech(null) });
      }
      for (const l of p.links ?? []) actions.push({ label: l.label, onClick: () => (setSpeech(null), void openDashboard(l.route)) });
      // every button reports back to the gatekeeper: acting resets its back-off, "Not now" feeds it
      const tracked = n.id
        ? actions.map((a) => ({ ...a, onClick: () => (a.dismiss ? track.current?.dismissed(n.id) : track.current?.acted(n.id), a.onClick()) }))
        : actions;
      const nudge = n.id ? { id: n.id, priority: n.priority } : undefined;
      setSpeech({ text: p.text, detail: p.detail, actions: tracked, until: Date.now() + speechMs(p.text, nudge?.priority, actions.length > 0), nudge });
    },
    [moods, setSpeech, setAnchor, setChatOpen, setPendingPrompt, charRect, sceneBusy, startScene, track],
  );
}

/** Backend `say` events → the gatekeeper (unprompted lines) or straight to the screen (reactive ones, previews).
 * Lines arrive from the webview's own modules (Tauri events) and from the Python backend (WebSocket); the
 * sidecar's `notify` pushes become native notifications here, so notification permission stays with the app. */
export function useSayListener(request: (p: SayPayload) => Promise<unknown>): void {
  useEffect(() => {
    const un = listen<SayPayload>(EVENTS.say, (e) => void request(e.payload.preview ? { ...e.payload, nudge: undefined } : e.payload));
    const offSay = onServerEvent<SayPayload>("say", (p) => void request(p.preview ? { ...p, nudge: undefined } : p));
    const offNotify = onServerEvent<{ title: string; body: string; silent?: boolean }>("notify", (n) => void notify(n.title, n.body, { silent: !!n.silent }));
    return () => {
      void un.then((f) => f());
      offSay();
      offNotify();
    };
  }, [request]);
}
