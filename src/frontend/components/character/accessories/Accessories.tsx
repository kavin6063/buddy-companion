import { useEffect, useRef } from "react";
import { backing, deviceRatio } from "../pixelScale";
import { SPRITE, type AnimName } from "../SpriteAnimations";
import type { Look } from "./slots";
import { drawBatteryBadge, drawHeadphones, drawScarf, drawSunglasses, type Put } from "./accessoryArt";

interface Props {
  anim: AnimName;
  /** The sprite frame being shown (from PixelCanvas onFrame). */
  frame: number;
  scale: number;
  flip: boolean;
  look: Look;
  /** Darkened with the sprite while asleep. */
  dim?: boolean;
  /** Reduce Motion: the low-battery badge stops blinking. */
  still?: boolean;
}

/** Margin (frame px) around the sprite so a band over the crown, the battery badge or a scarf tail can stick out. */
const PAD = 16;

/** Wearables drawn as pixel art over the sprite, following the head on every frame. */
export function Accessories({ anim, frame, scale, flip, look, dim = false, still = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = SPRITE.frameW + PAD * 2;
  const h = SPRITE.frameH + PAD * 2;
  const any = look.head || look.face || look.neck || look.badge;

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!any) return;
    const box = SPRITE.head(anim, frame, flip);
    const { eyes } = SPRITE;
    const img = ctx.createImageData(w, h);
    const put: Put = (x, y, col) => {
      const px = x + PAD;
      const py = y + PAD;
      if (px < 0 || py < 0 || px >= w || py >= h) return;
      img.data.set([col[0], col[1], col[2], 255], (py * w + px) * 4);
    };
    if (look.neck === "scarf") drawScarf(put, box, flip);
    if (look.head === "headphones") drawHeadphones(put, box, eyes);
    if (look.face === "sunglasses") drawSunglasses(put, box, eyes);
    // the low badge blinks with the sprite's frames (still under Reduce Motion)
    if (look.badge) drawBatteryBadge(put, box, look.badge, look.badge === "charging" || still || frame % 2 === 0);
    const off = new OffscreenCanvas(w, h);
    const octx = off.getContext("2d");
    if (!octx) return;
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, c.width, c.height);
  }, [anim, frame, flip, look, scale, any, w, h, still]);

  if (!any) return null;
  // backing store in device pixels (crisp on Retina), sized in CSS px
  const dpr = deviceRatio();
  return (
    <canvas
      ref={ref}
      width={backing(w * scale, dpr)}
      height={backing(h * scale, dpr)}
      className="pointer-events-none absolute transition-[filter] duration-700 [image-rendering:pixelated]"
      style={{ left: -PAD * scale, top: -PAD * scale, width: w * scale, height: h * scale, filter: dim ? "brightness(0.72) saturate(0.85)" : "none" }}
      aria-hidden
    />
  );
}
