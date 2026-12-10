import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { z } from "zod";
import type { SayPayload } from "@lib/main";
import type { Nudge, NudgeResult } from "@lib/nudge/types";
import { req } from "@lib/net/sidecar";
import { onReconnect, onServerEvent } from "../services/socket";
import type { Speech } from "./speech";

/** Input in the last few seconds counts as typing (PRD §2.4: idle < 3 s). */
const TYPING_IDLE_S = 3;
/** The gatekeeper's view of the user goes stale after 30 s; report well inside that. */
const HEARTBEAT_MS = 10_000;

export interface NudgeDeps {
  speechRef: RefObject<Speech | null>;
  fullscreen: RefObject<boolean>;
  /** A coding app is in front (a yes/no, never the app's name). */
  coding: RefObject<boolean>;
  /** Draws a nudge the gatekeeper let through (bubble or scene). */
  render: (p: SayPayload, n: Nudge<SayPayload>) => void;
}

export interface Nudges {
  request(p: SayPayload): Promise<NudgeResult>;
  dismissed(id: string): void;
  acted(id: string): void;
  expired(id: string): void;
  /** Gentle mode until this time (null = off): see nudge/policy.ts. */
  gentle: RefObject<number | null>;
  /** Drops queued nudges of one kind (charging clears battery warnings). */
  discardKind(kind: string): void;
}

async function idleSeconds(): Promise<number> {
  try {
    return z.number().parse(await invoke("get_idle_seconds"));
  } catch (e) {
    console.warn("idle check failed", e);
    return Infinity;
  }
}

async function windowVisible(): Promise<boolean> {
  try {
    return await getCurrentWindow().isVisible();
  } catch (e) {
    console.warn("visibility check failed", e);
    return true;
  }
}

const Shown = z.object({
  payload: z.record(z.string(), z.unknown()),
  nudge: z.object({ id: z.string(), kind: z.string(), priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]) }),
});

/**
 * The overlay's side of the gatekeeper, which lives in the Python backend: it reports what only the overlay can see
 * (typing, fullscreen, a P1 bubble on screen, gentle mode), forwards lines to the gatekeeper, draws what the gatekeeper
 * lets through (`nudge.show`), and reports what the user did with each one.
 */
export function useNudges({ speechRef, fullscreen, coding, render }: NudgeDeps): Nudges {
  const renderRef = useRef(render);
  renderRef.current = render;
  const gentle = useRef<number | null>(null);

  const attention = useCallback(
    async (needTyping: boolean) => {
      const now = Date.now();
      const s = speechRef.current;
      const [idle, visible] = await Promise.all([idleSeconds(), windowVisible()]);
      return {
        fullscreen: fullscreen.current,
        typing: needTyping && idle < TYPING_IDLE_S,
        p1Visible: !!s && s.until > now && s.nudge?.priority === 1,
        gentleUntil: gentle.current,
        // the sensing loops (headphones, battery notifications) skip work while the buddy is hidden or the user is away
        visible,
        idleS: Number.isFinite(idle) ? idle : 0,
        // the Developer tab's coding time (together with idleS and visible, the backend turns these reports into hours per day)
        coding: coding.current,
      };
    },
    [speechRef, fullscreen, coding],
  );

  // the gatekeeper's queue (flushed server-side) needs a fresh view of the user
  useEffect(() => {
    const report = () => void attention(true).then((a) => req("POST", "/nudges/attention", a)).catch(() => {});
    report();
    const id = window.setInterval(report, HEARTBEAT_MS);
    const off = onReconnect(report);
    return () => {
      clearInterval(id);
      off();
    };
  }, [attention]);

  // what the gatekeeper let through, wherever it came from (scheduler, a backend service, this overlay)
  useEffect(
    () =>
      onServerEvent<unknown>("nudge.show", (raw) => {
        const r = Shown.safeParse(raw);
        if (!r.success) return console.warn("ignoring malformed nudge.show", r.error);
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the payload is a SayPayload our server built or relayed; it was validated as an object above
        const p = r.data.payload as unknown as SayPayload;
        renderRef.current(p, { ...r.data.nudge, payload: p });
      }),
    [],
  );

  const request = useCallback(
    async (p: SayPayload): Promise<NudgeResult> => {
      if (!p.nudge) {
        renderRef.current(p, { id: "", kind: "reactive", priority: 0, payload: p });
        return "shown";
      }
      const a = await attention(p.nudge.priority > 0);
      const r = await req<{ result: NudgeResult }>("POST", "/nudges/request", { payload: p, attention: a }).catch((e) => {
        console.error("gatekeeper unreachable", e);
        return { result: "dropped" as const };
      });
      return r.result;
    },
    [attention],
  );

  const outcome = useCallback((id: string, o: "acted" | "dismissed" | "expired") => {
    if (id) void req("POST", `/nudges/${encodeURIComponent(id)}/outcome`, { outcome: o }).catch((e) => console.warn("nudge outcome failed", e));
  }, []);

  return useMemo(
    () => ({
      request,
      dismissed: (id: string) => outcome(id, "dismissed"),
      acted: (id: string) => outcome(id, "acted"),
      expired: (id: string) => outcome(id, "expired"),
      gentle,
      discardKind: (kind: string) => void req("POST", "/nudges/discard", { kind }).catch((e) => console.warn("discard failed", e)),
    }),
    [request, outcome],
  );
}
