// Preferences: source of truth is the config table; localStorage is a fast cache for first paint.
import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { Config, ConfigKey } from "@shared/config";
import { ensureReady } from "./api";
import { config } from "./settingsClient";

const CACHE_KEY = "buddy.config";

export function cachedConfig(): Partial<Config> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export async function loadConfig(): Promise<Config> {
  await ensureReady();
  const cfg = await config.getAll();
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
  return cfg;
}

export async function savePref(key: ConfigKey, value: string) {
  await ensureReady();
  await config.set(key, value);
  await loadConfig();
  await emit(EVENTS.configChanged, { key, value });
}

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isSuit, type Suit } from "../components/character/SpriteAnimations";

const toSuit = (v: string | undefined): Suit => (v && isSuit(v) ? v : "classic");

/** Current suit; also mirrors it onto <html data-suit> so the theme follows. */
export function useSuit(): Suit {
  const [suit, setSuit] = useState<Suit>(toSuit(cachedConfig().suit));
  useEffect(() => {
    const apply = () =>
      loadConfig()
        .then((c) => setSuit(toSuit(c.suit)))
        .catch(() => {});
    apply();
    const un = listen(EVENTS.configChanged, apply);
    return () => void un.then((f) => f());
  }, []);
  useEffect(() => {
    document.documentElement.dataset.suit = suit.startsWith("custom:") ? "custom" : suit;
  }, [suit]);
  return suit;
}
