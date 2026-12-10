import { useEffect, useMemo, useRef } from "react";
import { backing, deviceRatio } from "./pixelScale";
import { propColorsFor, SPRITE, type AnimName, type Suit } from "./SpriteAnimations";
import { isPropAnim, POSES, PROP_BOX, propAngle, renderProp, stepDrops, type Drop } from "./bottleProp";
import { heldSprite, type HeldLook } from "./heldObjects";

const { x0, y0, w, h } = PROP_BOX;

/** What the buddy holds in a scene: the task's object (or the avatar default) plus the avatar's size/offset. */
export interface Held extends HeldLook {
  /** Emoji or "obj:<name>"; null = `fallback`. */
  object: string | null;
  /** The avatar default held object (config held_emoji). */
  fallback: string;
}

/**
 * The held object on the buddy's outstretched arm, waving (and flicking droplets for the bottle), drawn beside the
 * sprite during reminder scenes. Built-in suits get the arm; custom avatars just get the object near their hand.
 */
export function HeldProp({ anim, scale, suit, held, still: forceStill }: { anim: AnimName | null; scale: number; suit: Suit; held: Held; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const active = !!anim && isPropAnim(anim);
  const sprite = useMemo(() => (active ? heldSprite(held.object, held.size, held.fallback) : null), [active, held.object, held.size, held.fallback]);
  const { dx, dy, rot } = held;

  useEffect(() => {
    if (!active || !anim || !isPropAnim(anim) || !sprite) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const buffer = document.createElement("canvas");
    buffer.width = w;
    buffer.height = h;
    const bctx = buffer.getContext("2d");
    if (!bctx) return;
    const img = bctx.createImageData(w, h);
    const still = forceStill || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shoulder = SPRITE.waterProp[anim]?.shoulder;
    if (!shoulder) return;
    const colors = propColorsFor(suit);
    const arm = colors ? colors[POSES[anim].arm] : null;
    const offset = [dx, dy] as const;
    const tilt = (rot * Math.PI) / 180;
    const start = performance.now();
    let last = start;
    let prev = propAngle(anim, 0, still) + tilt;
    let spin = 0;
    let drops: Drop[] = [];
    let raf = 0;
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const angle = propAngle(anim, t, still) + tilt;
      if (!still && sprite.drops) ({ drops, spin } = stepDrops(drops, dt, { anim, t, prevAngle: prev, angle, prevSpin: spin, offset, size: sprite.scale }));
      prev = angle;
      renderProp(img.data, { anim, shoulder, angle, drops, arm, held: sprite, offset });
      bctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(buffer, 0, 0, canvas.width, canvas.height);
      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active, anim, scale, suit, sprite, dx, dy, rot, forceStill]);

  if (!active || !sprite) return null;
  // backing store in device pixels (crisp on Retina), sized in CSS px
  const dpr = deviceRatio();
  return (
    <canvas
      ref={ref}
      width={backing(w * scale, dpr)}
      height={backing(h * scale, dpr)}
      aria-hidden
      className="pointer-events-none absolute [image-rendering:pixelated]"
      style={{ left: x0 * scale, top: y0 * scale, width: w * scale, height: h * scale }}
    />
  );
}
