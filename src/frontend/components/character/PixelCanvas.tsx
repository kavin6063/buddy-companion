import { useEffect, useRef } from "react";
import { backing, deviceRatio } from "./pixelScale";
import { frameAt, loadSheet, resolveAnim, SPRITE, type AnimName, type Suit } from "./SpriteAnimations";

interface Props {
  anim: AnimName;
  scale: number;
  flip?: boolean;
  suit?: Suit;
  /** Restart the animation clock when this changes. */
  animKey?: string | number;
  /** Hold the first frame (used when the buddy is told to stay still). */
  paused?: boolean;
  /** Slightly darkened (asleep); eases in and out. */
  dim?: boolean;
  /** Called whenever the drawn frame index changes (accessories follow the bob). */
  onFrame?: (frame: number) => void;
}

/** Draws the current animation frame with crisp nearest-neighbour scaling. */
export function PixelCanvas({ anim, scale, flip = false, animKey, suit = "classic", paused = false, dim = false, onFrame }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const start = useRef(performance.now());
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  useEffect(() => {
    start.current = performance.now();
  }, [anim, animKey]);

  useEffect(() => {
    let raf = 0;
    let alive = true;
    let last = -1;
    loadSheet(suit).then((img) => {
      const shown = resolveAnim(anim, suit);
      const draw = () => {
        if (!alive) return;
        const c = ref.current;
        const ctx = c?.getContext("2d");
        if (c && ctx) {
          const f = paused ? 0 : frameAt(shown, performance.now() - start.current);
          const key = f * 2 + (flip ? 1 : 0);
          if (key !== last) {
            if (Math.floor(last / 2) !== f) onFrameRef.current?.(f);
            last = key;
            const { frameW: w, frameH: h } = SPRITE;
            ctx.imageSmoothingEnabled = false;
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.save();
            if (flip) {
              ctx.translate(c.width, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(img, f * w, SPRITE.anims[shown].row * h, w, h, 0, 0, c.width, c.height);
            ctx.restore();
          }
        }
        raf = requestAnimationFrame(draw);
      };
      draw();
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [anim, flip, scale, suit, paused]);

  // backing store in device pixels, so a 1.5× sprite is exactly 3 device px per pixel on Retina
  const { frameW, frameH } = SPRITE;
  const dpr = deviceRatio();
  return (
    <canvas
      ref={ref}
      width={backing(frameW * scale, dpr)}
      height={backing(frameH * scale, dpr)}
      className="block transition-[filter] duration-700 [image-rendering:pixelated]"
      style={{ width: frameW * scale, height: frameH * scale, filter: dim ? "brightness(0.72) saturate(0.85)" : "none" }}
    />
  );
}
