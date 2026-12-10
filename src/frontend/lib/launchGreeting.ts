// The speech-bubble greeting at app launch: no question, so it doesn't expect an answer.
import type { Config } from "@shared/config";

export type TimeOfDay = "morning" | "afternoon" | "evening" | "night";

export function timeOfDay(d = new Date()): TimeOfDay {
  const h = d.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 22 ? "evening" : "night";
}

export function launchGreeting(cfg: Pick<Config, "user_name" | "buddy_name">, now = new Date()): string {
  const tod = timeOfDay(now);
  const hello = tod === "morning" ? "Good morning" : tod === "afternoon" ? "Good afternoon" : tod === "evening" ? "Good evening" : "Hey";
  const user = cfg.user_name.trim();
  const buddy = cfg.buddy_name.trim() || "Webby";
  return user ? `${hello}, ${user}! ${buddy}'s here 👋 Click me to chat.` : `${hello}! I'm ${buddy} 👋 Click me to say hi.`;
}
