import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import type { SayPayload } from "@lib/main";
import type { Nudge } from "@lib/nudge/types";
import { req } from "@lib/net/sidecar";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { MOOD_LABELS } from "../components/mood/moodFaces";
import { openDashboard } from "../services/api";
import { onServerEvent } from "../services/socket";
import type { SayText, Speech, SpeechAction } from "./speech";
import type { Nudges } from "./useNudges";

/** How long the five-face bubble waits for an answer (mood/schedule MOOD.promptMs). */
const PROMPT_MS = 30_000;
const Request = z.enum(["ask", "1", "2", "3", "4", "5"]);
const Answer = z.object({ reply: z.string(), band: z.enum(["low", "mid", "high"]), gentleUntil: z.number().nullable() });
const Ask = z.object({ text: z.string() });
type Score = 1 | 2 | 3 | 4 | 5;
const SCORES: Score[] = [1, 2, 3, 4, 5];

interface MoodDeps {
  buddy: RefObject<BuddyHandle | null>;
  nudges: Nudges;
  sayText: SayText;
  setSpeech: Dispatch<SetStateAction<Speech | null>>;
  /** A heart burst (a good day). */
  hearts: () => void;
}

export interface MoodControls {
  /** Draws the check-in bubble the gatekeeper let through. */
  present(p: SayPayload, n: Nudge<SayPayload>): void;
}

/** Mood Check-in (PRD Tier 2 §5), the drawing half: the Python backend decides when to ask, saves the answer and picks
 * the reply; this draws the five face chips and the reply (hearts on a good day), and forwards the tray's "Log Mood". */
export function useMood({ buddy, nudges, sayText, setSpeech, hearts }: MoodDeps): MoodControls {
  const nudgesRef = useRef(nudges);
  nudgesRef.current = nudges;

  const send = useCallback((score: Score, source: "prompt" | "tray") => {
    void req("POST", "/mood/answer", { score, source }).catch((e) => sayText(`Couldn't save that: ${String(e)}`));
  }, [sayText]);

  const present = useCallback(
    (p: SayPayload, n: Nudge<SayPayload>) => {
      const chips: SpeechAction[] = SCORES.map((score) => ({
        label: MOOD_LABELS[score],
        face: score,
        onClick: () => (n.id && nudgesRef.current.acted(n.id), send(score, "prompt")),
      }));
      chips.push({ label: "Not now", dismiss: true, onClick: () => (n.id && nudgesRef.current.dismissed(n.id), setSpeech(null)) });
      setSpeech({ text: p.text, actions: chips, until: Date.now() + PROMPT_MS, nudge: n.id ? { id: n.id, priority: n.priority } : undefined });
    },
    [send, setSpeech],
  );

  // the saved answer, wherever it came from (a chip, "mood 4", the tray, the dashboard's today card)
  useEffect(
    () =>
      onServerEvent<unknown>("mood.answer", (raw) => {
        const r = Answer.safeParse(raw);
        if (!r.success) return;
        if (r.data.gentleUntil !== null) nudgesRef.current.gentle.current = r.data.gentleUntil;
        if (r.data.band === "high") {
          hearts();
          void buddy.current?.hop();
        }
        sayText(r.data.reply, [{ label: "Add a note", onClick: () => (setSpeech(null), void openDashboard("/mood")) }, { label: "Thanks", onClick: () => setSpeech(null) }], 10_000);
      }),
    [hearts, buddy, sayText, setSpeech],
  );

  // "mood" typed: the check-in right away (reactive, no gatekeeper)
  useEffect(
    () =>
      onServerEvent<unknown>("mood.ask", (raw) => {
        const r = Ask.safeParse(raw);
        if (r.success) present({ text: r.data.text, moodPrompt: true }, { id: "", kind: "mood", priority: 2, payload: { text: "" } });
      }),
    [present],
  );

  // the tray's "Log Mood"
  useEffect(() => {
    let un: (() => void) | null = null;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<unknown>(EVENTS.moodRequest, (e) => {
        const r = Request.safeParse(e.payload);
        if (!r.success) return console.warn("ignoring malformed mood request", e.payload);
        if (r.data === "ask") return void req("POST", "/mood/ask").catch((err) => console.error("mood ask failed", err));
        const score = SCORES.find((x) => String(x) === r.data);
        if (score) send(score, "tray");
      }).then((f) => (un = f)),
    );
    return () => un?.();
  }, [send]);

  return { present };
}
