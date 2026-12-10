// The window's WebSocket to the Python backend: pushed events (say, data-changed,
// buddy-event, notify, config-changed) arrive here. Local subscribers get every
// message; the overlay additionally re-emits `buddy-event` onto the Tauri bus so
// the TypeScript automation engine (still in the webview) keeps hearing triggers.
import { emit } from "@tauri-apps/api/event";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import { invalidateSidecarInfo, sidecarInfo } from "@lib/net/sidecar";

const Envelope = z.object({ v: z.number(), type: z.string(), at: z.string(), payload: z.unknown() });
type Envelope = z.infer<typeof Envelope>;

const handlers = new Map<string, Set<(payload: unknown) => void>>();
const reconnectHandlers = new Set<() => void>();
let started: "overlay" | "dashboard" | null = null;
/** Set when this module instance is replaced by a hot reload: its socket must not keep reconnecting. */
let disposed = false;
let current: WebSocket | null = null;

// dev: a hot reload re-runs this module. The old instance closes its socket (no ghost connections) and the new one
// reconnects by itself — ensureReady() won't call connectSocket() again, since its memo lives in api.ts.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposed = true;
    current?.close();
  });
  void import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => connectSocket(getCurrentWindow().label === "buddy" ? "overlay" : "dashboard"))
    .catch(() => {});
}

/** Subscribe to one server event type. The payload type is the caller's contract, like Tauri's listen<T>. */
export function onServerEvent<T>(type: string, fn: (payload: T) => void): () => void {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the same unchecked boundary as Tauri's listen<T>: the payload comes from our own server, the subscriber declares its shape
  const h = fn as (payload: unknown) => void;
  const set = handlers.get(type) ?? new Set();
  set.add(h);
  handlers.set(type, set);
  return () => set.delete(h);
}

/** Runs after every reconnect (useData refetches, so nothing shown goes stale). */
export function onReconnect(fn: () => void): () => void {
  reconnectHandlers.add(fn);
  return () => reconnectHandlers.delete(fn);
}

const TauriEmit = z.object({ event: z.string(), payload: z.unknown() });

function dispatch(window: "overlay" | "dashboard", e: Envelope): void {
  for (const fn of handlers.get(e.type) ?? []) fn(e.payload);
  if (window !== "overlay") return;
  // the automation bus still lives in the overlay's TS backend: hand its triggers over
  if (e.type === "buddy-event") void emit(EVENTS.buddy, e.payload);
  // backend requests for features still in the webview ("music on", "mood", "weather")
  if (e.type === "tauri-emit") {
    const r = TauriEmit.safeParse(e.payload);
    if (r.success) void emit(r.data.event, r.data.payload);
  }
}

/** Opens (once) this window's socket with jittered reconnect. Safe to call repeatedly. */
export function connectSocket(window: "overlay" | "dashboard"): void {
  if (started) return;
  started = window;
  let attempt = 0;
  let everOpen = false;
  const open = async (): Promise<void> => {
    try {
      const { port, token } = await sidecarInfo();
      if (disposed) return;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}&window=${window}`);
      current = ws;
      ws.onopen = () => {
        attempt = 0;
        if (everOpen) for (const fn of reconnectHandlers) fn();
        everOpen = true;
        ws.send(JSON.stringify({ type: "hello", window }));
      };
      ws.onmessage = (m) => {
        const parsed = Envelope.safeParse(((): unknown => {
          try {
            return JSON.parse(String(m.data));
          } catch {
            return null;
          }
        })());
        if (parsed.success) dispatch(window, parsed.data);
        else console.error("bad server event", parsed.error);
      };
      ws.onclose = () => retry();
      ws.onerror = () => ws.close();
    } catch {
      retry();
    }
  };
  const retry = (): void => {
    if (disposed) return;
    attempt += 1;
    // the server may have restarted on a new port: drop the cached address before reconnecting
    if (attempt > 1) invalidateSidecarInfo();
    const delay = Math.min(10_000, 500 * 2 ** Math.min(attempt, 5)) * (0.7 + Math.random() * 0.6);
    setTimeout(() => void open(), delay);
  };
  void open();
}
