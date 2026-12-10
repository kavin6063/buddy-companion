import { useEffect, useState } from "react";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import { req } from "@lib/net/sidecar";
import { onServerEvent } from "../services/socket";
import { useTauriRequest } from "./useTauriRequest";

const MusicEvent = z.object({ playing: z.boolean(), source: z.enum(["Spotify", "Music", "manual"]).nullable() });

/** Is music playing (PRD Tier 2 §3.6)? The Python backend asks Spotify/Music (when opted in) or follows manual mode and
 * pushes the answer (`music`); the tray's "Music Mode" item is forwarded to it. */
type Source = "Spotify" | "Music" | "manual" | null;

export function useMusic(): { music: boolean; source: Source } {
  const [state, setState] = useState<{ music: boolean; source: Source }>({ music: false, source: null });
  useEffect(
    () =>
      onServerEvent<unknown>("music", (raw) => {
        const r = MusicEvent.safeParse(raw);
        if (r.success) setState({ music: r.data.playing, source: r.data.source });
      }),
    [],
  );
  useTauriRequest(EVENTS.musicRequest, () => void req("POST", "/music/manual", { request: "toggle" }).catch((e) => console.error("music mode failed", e)));
  return state;
}
