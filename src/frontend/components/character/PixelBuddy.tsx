import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { CHARACTER } from "@shared/constants";
import { PixelCanvas } from "./PixelCanvas";
import { HeldProp, type Held } from "./HeldProp";
import { SleepZ } from "./SleepZ";
import { Accessories } from "./accessories/Accessories";
import { Particles } from "./accessories/Particles";
import { EMPTY_LOOK, type Look } from "./accessories/slots";
import { useMusicBob } from "./accessories/useMusicBob";
import { holdStill, isSleepAnim, SPRITE, type AnimName, type Suit } from "./SpriteAnimations";
import { threadWidth } from "./webThread";
import { clampAx, clampLen, useBuddyRig, type Rect } from "./useBuddyRig";
import { useBuddyHandle, type BuddyHandle } from "./useBuddyHandle";
import { useSpriteLoop } from "./useSpriteLoop";
import { usePlayMode } from "./usePlayMode";

export type { Rect } from "./useBuddyRig";

export type { BuddyHandle, Corner, SceneEntrance } from "./useBuddyHandle";

interface Props {
  scale?: number;
  suit?: Suit;
  /** What the buddy holds out during reminder scenes. */
  held: Held;
  /** Wearables and particles (accessories/slots.ts). */
  look?: Look;
  /** A one-off particle burst (hearts for a good mood, sparkle on equip); each new `n` fires once. */
  burstKey?: { type: "hearts" | "sparkle"; n: number } | null;
  /** Stay perfectly still (right-click → Stay still). */
  idle: boolean;
  /** Play mode (right-click → Play mode): dragging stretches the web from its anchor and lets go with a spring-back. */
  play: boolean;
  /** Saved spot: anchor as a fraction of screen width, rope length in px. */
  saved: { anchorFrac: number | null; len: number | null } | null;
  onActivate: () => void;
  /** Called on every press or drag of the buddy; resets its sleep timer. */
  onInteract?: () => void;
  onContextMenu: () => void;
  /** Called when the user drops the buddy somewhere new. */
  onMoved: (anchorFrac: number, len: number) => void;
  /** Called every frame with the character's on-screen rect. */
  onRect: (r: Rect) => void;
}

export const PixelBuddy = forwardRef<BuddyHandle, Props>(function PixelBuddy(
  { scale = CHARACTER.scale, suit = "classic", held, look = EMPTY_LOOK, burstKey = null, idle, play, saved, onActivate, onInteract, onContextMenu, onMoved, onRect },
  ref,
) {
  const W = SPRITE.frameW * scale;
  const H = SPRITE.frameH * scale;

  const heldRef = useRef(held);
  heldRef.current = held;
  const [anim, setAnim] = useState<AnimName>("hang");
  const [flip, setFlip] = useState(false);
  const [walkerAnim, setWalkerAnim] = useState<AnimName | null>(null);
  const [frame, setFrame] = useState(0);
  const [walkerFrame, setWalkerFrame] = useState(0);
  const reducedMotion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // music: a 1px head bob in the resting poses only (never while walking, swinging or dragged)
  const bob = useMusicBob(look.notes && !reducedMotion && (anim.startsWith("hang") || anim === "idle" || anim === "sit"));
  const placed = useRef(false);
  const s = useBuddyRig({ idle, play, onRect });
  const { rigEl, webHalo, webSilk, bodyEl, walkerEl, shotEl, releasedEl, rig, mode } = s;

  // restore the saved spot once config arrives (unless the user already moved it)
  useEffect(() => {
    if (!saved || placed.current) return;
    placed.current = true;
    if (saved.anchorFrac != null) rig.current.ax = clampAx(saved.anchorFrac * window.innerWidth, W);
    if (saved.len != null) rig.current.len = clampLen(saved.len, H);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the first config (saved spot) arrives
  }, [saved]);

  useSpriteLoop(s, { W, H, scale }, { setAnim, setFlip });

  useBuddyHandle(ref, s, { W, H, scale, idle, heldRef, setWalkerAnim, onMoved });

  const { onPointerDown, onPointerMove, onPointerUp } = usePlayMode(s, { W, H, scale, onActivate, onInteract, onMoved });

  return (
    <>
      <div ref={rigEl} className="absolute top-0 left-0 size-0 origin-top-left !pointer-events-none will-change-transform">
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} aria-hidden>
          {/* dark halo first so the light silk shows on any wallpaper */}
          <path ref={webHalo} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={threadWidth() + 2} strokeLinecap="round" />
          <path ref={webSilk} fill="none" stroke="#eef0f8" strokeWidth={threadWidth()} strokeLinecap="round" />
        </svg>
        <div
          ref={bodyEl}
          className="pointer-events-auto absolute top-0 left-0 cursor-grab touch-none select-none drop-shadow-[0_3px_2px_rgba(0,0,0,0.3)] will-change-transform active:cursor-grabbing"
          style={{ width: W, height: H }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            if (mode.current === "scene") return;
            onInteract?.();
            onContextMenu();
          }}
          title="Click to say hi · double-click to chat · drag to move · right-click for options"
        >
          <div style={{ transform: bob ? `translateY(${scale}px)` : undefined }}>
            <PixelCanvas anim={anim} scale={scale} suit={suit} flip={flip} dim={isSleepAnim(anim)} paused={holdStill(anim, idle)} onFrame={setFrame} />
            <Accessories anim={anim} frame={frame} scale={scale} flip={flip} look={look} dim={isSleepAnim(anim)} still={reducedMotion} />
          </div>
          {isSleepAnim(anim) && <SleepZ scale={scale} flip={flip} anim={anim} frame={frame} />}
          <Particles anim={anim} frame={frame} scale={scale} flip={flip} notes={look.notes} rain={look.rain} burstKey={burstKey} reducedMotion={reducedMotion} />
          {/* reminder scenes: the held object on his outstretched arm, swinging along with him */}
          <HeldProp anim={anim} scale={scale} suit={suit} held={held} />
        </div>
      </div>
      {/* screen-wide swinging: the web being shot from the free hand, and the one just let go */}
      <svg className="!pointer-events-none fixed inset-0 overflow-visible" width="100%" height="100%" aria-hidden>
        <line ref={releasedEl} stroke="#eef0f8" strokeWidth={threadWidth()} strokeLinecap="round" style={{ display: "none" }} />
        <line ref={shotEl} stroke="#eef0f8" strokeWidth={threadWidth()} strokeLinecap="round" style={{ display: "none", filter: "drop-shadow(0 0 1px rgba(0,0,0,0.5))" }} />
      </svg>
      <div ref={walkerEl} className="absolute top-0 left-0 !pointer-events-none drop-shadow-[0_3px_2px_rgba(0,0,0,0.3)] will-change-transform" style={{ width: W, height: H, display: "none" }}>
        {walkerAnim && <PixelCanvas anim={walkerAnim} scale={scale} suit={suit} onFrame={setWalkerFrame} />}
        {walkerAnim && <Accessories anim={walkerAnim} frame={walkerFrame} scale={scale} flip={false} look={look} />}
        <HeldProp anim={walkerAnim} scale={scale} suit={suit} held={held} />
      </div>
    </>
  );
});
