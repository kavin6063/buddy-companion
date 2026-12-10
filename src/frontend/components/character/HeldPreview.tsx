import { PixelCanvas } from "./PixelCanvas";
import { HeldProp, type Held } from "./HeldProp";
import type { Suit } from "./SpriteAnimations";

/**
 * The buddy holding `held`, live (waving, droplets) — what an action reminder will look like.
 * `pose` "hang" previews the swing entrance, "stand" the walk-in.
 */
export function HeldPreview({ suit, held, pose = "stand", scale = 2, still }: { suit: Suit; held: Held; pose?: "hang" | "stand"; scale?: number; still?: boolean }) {
  const anim = pose === "hang" ? "hang_bottle" : "show_bottle";
  // the frame box around the buddy that the held object can reach (sprite px): x -10..120, y -70..70
  const box = { x: -10, y: -70, w: 130, h: 140 };
  return (
    <div
      aria-label="Live preview"
      className="relative shrink-0 overflow-hidden rounded-xl border-2 border-ink bg-[radial-gradient(circle_at_50%_40%,var(--color-panel-2),var(--color-panel))]"
      style={{ width: box.w * scale, height: box.h * scale }}
    >
      {pose === "hang" && <div aria-hidden className="absolute top-0 w-px bg-fg/40" style={{ left: (32 - box.x) * scale, height: -box.y * scale }} />}
      <div className="absolute" style={{ left: -box.x * scale, top: -box.y * scale, width: 64 * scale, height: 64 * scale }}>
        <PixelCanvas anim={anim} scale={scale} suit={suit} />
        <HeldProp anim={anim} scale={scale} suit={suit} still={still} held={held} />
      </div>
    </div>
  );
}
