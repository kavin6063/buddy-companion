import { useEffect, useState, type RefObject } from "react";
import { z } from "zod";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { onServerEvent } from "../services/socket";

const AudioEvent = z.object({ headphones: z.boolean(), device: z.string(), hop: z.boolean().optional() });

/** Headphones (PRD Tier 2 §3.4), the drawing half: the Python backend polls the default output and tells us when a
 * headset becomes (or stops being) it; we wear them, with a hop when they just went on. */
export function useAudio({ buddy }: { buddy: RefObject<BuddyHandle | null> }): { headphones: boolean; device: string } {
  const [state, setState] = useState({ headphones: false, device: "" });
  useEffect(
    () =>
      onServerEvent<unknown>("audio", (raw) => {
        const r = AudioEvent.safeParse(raw);
        if (!r.success) return console.warn("ignoring malformed audio event", raw);
        setState({ headphones: r.data.headphones, device: r.data.device });
        if (r.data.hop) void buddy.current?.hop();
      }),
    [buddy],
  );
  return state;
}
