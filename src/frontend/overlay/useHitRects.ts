import { useEffect, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Rect } from "../components/character/PixelBuddy";

/** Reports the clickable regions (character + open bubbles) to the native side (~10 Hz, only when changed). */
export function useHitRects(charRect: RefObject<Rect>, chatEl: RefObject<HTMLDivElement | null>, speechEl: RefObject<HTMLDivElement | null>): void {
  const lastSent = useRef("");
  useEffect(() => {
    const t = setInterval(() => {
      const rects: Rect[] = [charRect.current];
      for (const el of [chatEl.current, speechEl.current]) {
        if (!el) continue;
        const b = el.getBoundingClientRect();
        rects.push({ x: b.left, y: b.top, w: b.width, h: b.height });
      }
      const key = JSON.stringify(rects.map((r) => [r.x, r.y, r.w, r.h].map(Math.round)));
      if (key !== lastSent.current) {
        lastSent.current = key;
        void invoke("set_hit_rects", { rects });
      }
    }, 100);
    return () => clearInterval(t);
  }, [charRect, chatEl, speechEl]);
}
