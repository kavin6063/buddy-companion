import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

/** Runs `fn` whenever the tray, a shortcut or another window emits `event` (payloads are ignored). */
export function useTauriRequest(event: string, fn: () => void): void {
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    const un = listen(event, () => cb.current());
    return () => void un.then((f) => f());
  }, [event]);
}
