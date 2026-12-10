// Settings, uploaded avatars and the Ollama models over HTTP — the Python backend owns the
// config table, the avatars table and the Ollama connection.
import { z } from "zod";
import { CONFIG_DEFAULTS, isConfigKey, type Config, type ConfigKey } from "@shared/config";
import { req } from "@lib/net/sidecar";
import { onServerEvent } from "./socket";

export const config = {
  /** Every setting, with the default for any the user never changed. */
  getAll: async (): Promise<Config> => {
    const out: Config = { ...CONFIG_DEFAULTS };
    for (const [k, v] of Object.entries(z.record(z.string(), z.string()).parse(await req<unknown>("GET", "/config")))) if (isConfigKey(k)) out[k] = v;
    return out;
  },
  set: (key: ConfigKey, value: string): Promise<void> => req("PUT", `/config/${key}`, { value }),
};

/** A user-uploaded sprite sheet using Buddy's layout; the sprite itself (a PNG data URL) is fetched on its own. */
export interface Avatar {
  id: number;
  name: string;
  score: number | null;
  created_at: string;
}
const AvatarList = z.array(z.object({ id: z.number(), name: z.string(), score: z.number().nullable(), created_at: z.string() }));

export const avatars = {
  /** Suit id stored in config for a custom avatar. */
  avatarSuit: (id: number) => `custom:${id}` as const,
  list: async (): Promise<Avatar[]> => AvatarList.parse(await req<unknown>("GET", "/avatars")),
  /** The sprite data URL, or null when the avatar is gone. */
  sprite: async (id: number): Promise<string | null> => {
    try {
      return z.object({ sprite: z.string() }).parse(await req<unknown>("GET", `/avatars/${id}/sprite`)).sprite;
    } catch (e) {
      console.warn(`avatar ${id} unavailable`, e);
      return null;
    }
  },
  create: async (a: { name: string; sprite: string; score: number }): Promise<number> => z.object({ id: z.number() }).parse(await req<unknown>("POST", "/avatars", a, { timeoutMs: 60_000 })).id,
  remove: (id: number): Promise<void> => req("DELETE", `/avatars/${id}`),
};

export interface ModelInfo {
  name: string;
  size: number;
  details?: { parameter_size?: string; quantization_level?: string; family?: string };
}
const Status = z.object({
  online: z.boolean(),
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      details: z.object({ parameter_size: z.string().optional(), quantization_level: z.string().optional(), family: z.string().optional() }).optional(),
    }),
  ),
});
const Progress = z.object({ name: z.string(), status: z.string(), pct: z.number().nullable() });

export const ollama = {
  status: async (): Promise<{ online: boolean; models: ModelInfo[] }> => Status.parse(await req<unknown>("GET", "/ollama/status")),
  /** Downloads a model; `onProgress` follows the backend's pushes while the call stays open (it can take minutes). */
  pull: async (name: string, onProgress: (status: string, pct: number | null) => void): Promise<void> => {
    const off = onServerEvent<unknown>("ollama.pull", (raw) => {
      const p = Progress.safeParse(raw);
      if (p.success && p.data.name === name) onProgress(p.data.status, p.data.pct);
    });
    try {
      await req("POST", "/ollama/pull", { name }, { timeoutMs: 6 * 3_600_000 });
    } finally {
      off();
    }
  },
  remove: (name: string): Promise<void> => req("POST", "/ollama/delete", { name }),
};
