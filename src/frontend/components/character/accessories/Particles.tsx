import { useEffect, useRef } from "react";
import { backing, deviceRatio } from "../pixelScale";
import { SPRITE, type AnimName } from "../SpriteAnimations";
import { burst, emit, fpsFor, glyphFor, newEmitter, PARTICLE_COLORS, placement, step, NOTE1, HEART } from "./emitter";

interface Props {
  anim: AnimName;
  frame: number;
  scale: number;
  flip: boolean;
  notes: boolean;
  rain: boolean;
  /** Changes to this value trigger one burst (hearts for a good mood, sparkle when something is equipped). */
  burstKey: { type: "hearts" | "sparkle"; n: number } | null;
  reducedMotion: boolean;
}

/** Extra room (frame px) around the sprite: rain starts above, notes drift past the crown. */
const PAD = 32;

/** Pooled particles over the sprite. Under Reduce Motion a static ♪ badge (or one heart) stands in. */
export function Particles({ anim, frame, scale, flip, notes, rain, burstKey, reducedMotion }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const emitter = useRef(newEmitter());
  const want = useRef({ notes, rain });
  want.current = { notes: notes && !reducedMotion, rain: rain && !reducedMotion };
  const pose = useRef({ anim, frame, flip });
  pose.current = { anim, frame, flip };
  const w = SPRITE.frameW + PAD * 2;
  const h = SPRITE.frameH + PAD * 2;
  // drawn in device pixels: one sprite pixel is `k` backing pixels (crisp at 1.5×)
  const dpr = deviceRatio();
  const k = scale * dpr;

  useEffect(() => {
    if (!burstKey || reducedMotion) return;
    const p = pose.current;
    const head = SPRITE.head(p.anim, p.frame, p.flip);
    burst(emitter.current, burstKey.type, head.cx, head.upright ? head.top : head.bottom, performance.now(), Math.random);
  }, [burstKey, reducedMotion]);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const e = emitter.current;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const fps = fpsFor(want.current, e.pool.some((p) => p.alive));
      if (!fps || now - last < 1000 / fps) return;
      last = now;
      const c = ref.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const p = pose.current;
      const head = SPRITE.head(p.anim, p.frame, p.flip);
      emit(e, { head, frameW: SPRITE.frameW }, want.current, now, Math.random);
      step(e, now);
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of e.pool) {
        if (!p.alive) continue;
        const { x, y, t, alpha } = placement(p, now);
        const g = glyphFor(p, t);
        const [r, gg, b] = PARTICLE_COLORS[p.type];
        ctx.fillStyle = `rgba(${r},${gg},${b},${alpha.toFixed(2)})`;
        g.forEach((row, gy) => [...row].forEach((on, gx) => on === "1" && ctx.fillRect(Math.round(x + gx + PAD) * k, Math.round(y + gy + PAD) * k, k, k)));
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [scale, k]);

  const badge = reducedMotion ? (notes ? NOTE1 : burstKey?.type === "hearts" ? HEART : null) : null;
  const head = SPRITE.head(anim, frame, flip);
  return (
    <>
      <canvas
        ref={ref}
        width={backing(w * scale, dpr)}
        height={backing(h * scale, dpr)}
        className="pointer-events-none absolute [image-rendering:pixelated]"
        style={{ left: -PAD * scale, top: -PAD * scale, width: w * scale, height: h * scale }}
        aria-hidden
      />
      {badge && (
        <svg className="pointer-events-none absolute" style={{ left: (head.cx + 12) * scale, top: ((head.upright ? head.top : head.bottom) - 6) * scale }} width={5 * scale} height={5 * scale} shapeRendering="crispEdges" aria-hidden>
          {badge.map((row, y) => [...row].map((on, x) => (on === "1" ? <rect key={`${x}-${y}`} x={x * scale} y={y * scale} width={scale} height={scale} fill={notes ? "#ffe278" : "#f05a78"} /> : null)))}
        </svg>
      )}
    </>
  );
}
