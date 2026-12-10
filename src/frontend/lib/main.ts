import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { SayPayload } from "./reminders";

export type { SayPayload } from "./reminders";

export async function say(p: SayPayload) {
  await emit(EVENTS.say, p);
}

/** A native notification. macOS plays no sound unless one is named, so `silent` just leaves it out. */
export async function notify(title: string, body: string, opts: { silent?: boolean } = {}) {
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification(opts.silent ? { title, body } : { title, body, sound: "Ping" });
}
