import { useMemo, useRef } from "react";
import type { Config } from "@shared/config";
import { savePref } from "../services/storage";

export interface SavedSpot {
  saved: { anchorFrac: number | null; len: number | null } | null;
  /** Debounced save of where the user dropped the buddy. */
  onMoved: (frac: number, len: number) => void;
}

/** The buddy's saved web anchor / rope length from the first loaded config, and a debounced saver for new spots. */
export function useSavedSpot(cfg: Config | null): SavedSpot {
  const saved = useMemo(
    () =>
      cfg
        ? {
            anchorFrac: cfg.anchor_x !== "" && !isNaN(Number(cfg.anchor_x)) ? Number(cfg.anchor_x) : null,
            len: cfg.rope_len !== "" && !isNaN(Number(cfg.rope_len)) ? Number(cfg.rope_len) : null,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the first loaded config matters; later saves come from the buddy itself
    [cfg != null],
  );
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMoved = (frac: number, len: number) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void savePref("anchor_x", frac.toFixed(4));
      void savePref("rope_len", String(Math.round(len)));
    }, 400);
  };
  return { saved, onMoved };
}
