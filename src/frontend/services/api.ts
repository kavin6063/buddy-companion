// One import surface for the UI: the clients of the Python backend plus the pure helpers that stay in the webview.
// Every mutation notifies other windows to refresh.
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { EVENTS } from "@shared/constants";
import { connectSocket, onReconnect, onServerEvent } from "./socket";
import * as actionsClient from "./actionsClient";

/** Tasks, reminders and alarms: answered by the Python backend over HTTP (wave 1 of the migration). */
export const actions = actionsClient;
export * as habits from "./habitsClient";
export { config, avatars, ollama, type Avatar, type ModelInfo } from "./settingsClient";
export { memories, proactivity, io, type Suggestion, type ChatMessage } from "./libraryClient";
/** Recipes and focus sessions: run by the Python backend (wave 5). */
export { recipes, focus } from "./automationClient";
export * as draft from "@lib/actions/draft";
export * as when from "@lib/actions/when";
export * as describe from "@lib/actions/describe";
export * as actionInput from "@lib/actions/input";
export { groupActions, type ActionGroup } from "@lib/actions/group";
export { SNOOZE_MIN } from "@lib/actions/lifecycle";
export * as reminders from "@lib/reminders";
export { analyzeSprite, SPRITE_SPEC, expectedSize, type SpriteReport } from "@lib/avatars/analyzeSprite";
export * as imageSheet from "@lib/avatars/imageSheet";

export { sendMessage } from "./chatClient";
export type { DialogReply, DraftView, ChatDraft, DraftPatch } from "@lib/ai/intent/types";
export { defaultAction } from "@lib/ai/intent/types";

/** Chat task drafts (preview card buttons) — answered by the Python backend. */
export { chatDrafts } from "./chatClient";
export { PERSONALITIES, PERSONALITY_IDS } from "@lib/ai/personality";
export { notify } from "@lib/main";
export { dnd, quick } from "./companionClient";
export * as lines from "@lib/lines/pick";

let ready: Promise<void> | null = null;
export function ensureReady() {
  ready ??= (async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    connectSocket(getCurrentWindow().label === "buddy" ? "overlay" : "dashboard");
  })();
  return ready;
}

export const dataChanged = () => emit(EVENTS.dataChanged);

/** Runs a mutation and broadcasts a refresh. */
export async function mutate<T>(fn: () => Promise<T>): Promise<T> {
  const r = await fn();
  await dataChanged();
  return r;
}

export const openDashboard = (route?: string) => invoke("open_dashboard", { route });

/** Loads data and reloads whenever anything changes in any window. */
export function useData<T>(fetcher: () => Promise<T>, deps: unknown[] = []): [T | undefined, () => void] {
  const [data, setData] = useState<T>();
  const load = useCallback(() => {
    ensureReady()
      .then(fetcher)
      .then(setData)
      .catch((e) => console.error(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass `deps` explicitly; `fetcher` is usually an inline closure
  }, deps);
  useEffect(() => {
    load();
    // changes announced by the Python backend (WS) and by webview-side code (Tauri events) both refresh
    const offs = [onServerEvent("data-changed", load), onServerEvent("buddy-event", load), onReconnect(load)];
    const uns = [listen(EVENTS.dataChanged, load), listen(EVENTS.buddy, load)];
    return () => {
      offs.forEach((f) => f());
      uns.forEach((u) => u.then((f) => f()));
    };
  }, [load]);
  return [data, load];
}
