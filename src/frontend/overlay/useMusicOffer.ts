import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { z } from "zod";
import { savePref } from "../services/storage";
import { onServerEvent } from "../services/socket";
import type { SayText, Speech } from "./speech";

const Offer = z.object({ app: z.string() });

/**
 * Music detection is opt-in (it needs the macOS Automation permission). The Python backend notices Spotify or Music
 * open while it's off and asks at most once a week (`music.offer`); this draws the question and saves the answer.
 */
export function useMusicOffer({ sayText, setSpeech }: { sayText: SayText; setSpeech: Dispatch<SetStateAction<Speech | null>> }): void {
  const sayRef = useRef(sayText);
  sayRef.current = sayText;
  useEffect(
    () =>
      onServerEvent<unknown>("music.offer", (raw) => {
        const r = Offer.safeParse(raw);
        if (!r.success) return;
        sayRef.current(
          `${r.data.app} is open! Want me to bop along when music plays? macOS will ask once.`,
          [
            { label: "Yes, dance along", onClick: () => (setSpeech(null), void savePref("audio_detect_music_apps", "yes")) },
            { label: "Not now", onClick: () => setSpeech(null) },
          ],
          30_000,
        );
      }),
    [setSpeech],
  );
}
