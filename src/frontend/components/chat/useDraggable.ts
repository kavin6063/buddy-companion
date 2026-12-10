import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export interface Pos {
  x: number;
  y: number;
}
interface Size {
  w: number;
  h: number;
}

/** Keep a window of `size` fully on screen (with `margin`); one bigger than the screen pins to the top-left margin. */
export function clampToViewport(pos: Pos, size: Size, viewport: Size, margin = 8): Pos {
  const clamp = (v: number, max: number) => Math.max(margin, Math.min(max - margin, v));
  return { x: clamp(pos.x, viewport.w - size.w), y: clamp(pos.y, viewport.h - size.h) };
}

const INTERACTIVE = "button, textarea, input, a, select";

/**
 * Drag a window by its header/footer. `el` is the window itself, `home` its default top-left. Controls inside
 * the handle keep working because drags starting on them are ignored. The window never leaves the screen.
 */
export function useDraggable(el: RefObject<HTMLElement | null>, home: Pos): { pos: Pos; dragProps: { onPointerDown: (e: ReactPointerEvent) => void } } {
  const [moved, setMoved] = useState<Pos | null>(null);
  const grab = useRef<Pos | null>(null);
  const pos = moved ?? home;

  const fit = useCallback(
    (p: Pos): Pos => {
      const b = el.current?.getBoundingClientRect();
      return b ? clampToViewport(p, { w: b.width, h: b.height }, { w: window.innerWidth, h: window.innerHeight }) : p;
    },
    [el],
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest(INTERACTIVE))) return;
    grab.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    e.preventDefault();
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (grab.current) setMoved(fit({ x: e.clientX - grab.current.x, y: e.clientY - grab.current.y }));
    };
    const up = () => (grab.current = null);
    const resize = () => setMoved((m) => (m ? fit(m) : m));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("resize", resize);
    };
  }, [fit]);

  return { pos, dragProps: { onPointerDown } };
}
