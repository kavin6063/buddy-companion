import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { SayPayload } from "@lib/main";
import { moodFor, type MoodController } from "@lib/mood/mood";
import type { Config } from "@shared/config";
import type { BuddyHandle, SceneEntrance } from "../components/character/PixelBuddy";
import { mutate, reminders } from "../services/api";
import { playAlarm, playChime } from "../services/alarmSound";
import { SCENE_BUTTONS, SCENE_TIMEOUT_MS, sceneEffect, sceneRetry, type SceneResult } from "../services/sceneActions";
import type { Speech } from "./speech";

/** What the scene needs from the overlay; all stable (refs, React setters, the memoised mood controller). */
export interface SceneDeps {
  buddy: RefObject<BuddyHandle | null>;
  /** Tells the gatekeeper when one of its bubbles times out untouched. */
  onExpired: RefObject<((id: string) => void) | null>;
  cfgRef: RefObject<Config | null>;
  moods: MoodController;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
  setChatOpen: Dispatch<SetStateAction<boolean>>;
  setCmdOpen: Dispatch<SetStateAction<boolean>>;
}

export interface SceneControls {
  /** The object the current scene's task holds (null = the avatar default). */
  sceneHeld: string | null;
  /** True while a reminder scene is showing (plain speech must not interrupt it). */
  sceneBusy: RefObject<boolean>;
  startScene: (p: SayPayload) => Promise<void>;
}

/** The action-reminder scene: the buddy brings the task's object over, rings, and reacts to the bubble's buttons. */
export function useScene({ buddy, onExpired, cfgRef, moods, setSpeech, setChatOpen, setCmdOpen }: SceneDeps): SceneControls {
  const sceneBusy = useRef(false);
  const [sceneHeld, setSceneHeld] = useState<string | null>(null);
  /** Stops the alarm / reminder clip; set while that scene is showing. */
  const soundStop = useRef<(() => void) | null>(null);
  const sceneTask = useRef<number | null>(null);

  const finishScene = useCallback(
    async (occurrenceId: number, result: SceneResult, preview = false) => {
      setSpeech(null);
      soundStop.current?.();
      soundStop.current = null;
      sceneTask.current = null;
      if (!preview && occurrenceId) await mutate(sceneEffect(result, occurrenceId)).catch((e) => console.error("scene answer failed", e));
      if (result === "done") moods.apply(moodFor("task.completed"));
      await buddy.current?.endScene(result === "done" ? "done" : "snooze");
      setSceneHeld(null);
      sceneBusy.current = false;
    },
    [setSpeech, moods, buddy],
  );

  const startScene = useCallback(
    async (p: SayPayload) => {
      const kind = p.kind;
      if (!kind) return; // callers only start scenes for payloads with a kind
      const occurrenceId = p.occurrenceId ?? 0;
      const sound = cfgRef.current?.alarm_sound;
      if (kind === "alarm" && occurrenceId && sceneTask.current === occurrenceId) {
        // the same alarm ringing again while its scene is still up: just beep again
        soundStop.current?.();
        soundStop.current = playAlarm(sound, SCENE_TIMEOUT_MS.alarm);
        return;
      }
      if (sceneBusy.current || !buddy.current) {
        // already showing one: try again a bit later instead of dropping it (alarms ring again by themselves)
        if (kind === "alarm") playAlarm(sound, 5000);
        const retry = p.preview || !occurrenceId ? null : sceneRetry(kind, occurrenceId);
        if (retry) await mutate(retry).catch(() => {});
        return;
      }
      sceneBusy.current = true;
      sceneTask.current = occurrenceId;
      soundStop.current = kind === "alarm" ? playAlarm(sound, SCENE_TIMEOUT_MS.alarm) : playChime(sound);

      setChatOpen(false);
      setCmdOpen(false);
      setSpeech(null);
      setSceneHeld(p.emoji ?? null);
      const style = p.alertStyle;
      const entrance: SceneEntrance = style === "walk" ? "walk" : style === "random" ? (Math.random() < 0.5 ? "swing" : "walk") : "swing";
      await buddy.current.playScene(entrance);
      const preview = !!p.preview;
      setSpeech({
        text: p.text,
        until: Date.now() + (preview ? 20_000 : SCENE_TIMEOUT_MS[kind]),
        scene: { occurrenceId, kind, preview, emoji: reminders.displayEmoji(p.emoji ?? cfgRef.current?.held_emoji, "🔔"), detail: p.detail },
        actions: SCENE_BUTTONS[kind].map((b) => ({ label: b.label, icon: b.icon, onClick: () => void finishScene(occurrenceId, b.result, preview) })),
      });
    },
    [cfgRef, buddy, setChatOpen, setCmdOpen, setSpeech, finishScene],
  );

  // expire speech; an expired scene counts as a timeout
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setSpeech((s) => {
        if (s && s.until < now) {
          if (s.scene) void finishScene(s.scene.occurrenceId, "timeout", s.scene.preview);
          else if (s.nudge) onExpired.current?.(s.nudge.id);
          return null;
        }
        return s;
      });
    }, 500);
    return () => clearInterval(t);
  }, [setSpeech, finishScene, onExpired]);

  return { sceneHeld, sceneBusy, startScene };
}
