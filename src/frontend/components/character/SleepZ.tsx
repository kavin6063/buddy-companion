import { SPRITE, type AnimName } from "./SpriteAnimations";

// Floating "Z"s that grow as they drift up from the sleeping buddy's head, drawn as pixel bitmaps.
const Z = ["11111", "00010", "00100", "01000", "11111"];
const DELAYS = [0, 1.2, 2.4];

/** Decoration only: pointer-events-none, so it never gets in the way of clicking the buddy. */
export function SleepZ({ scale, flip, anim, frame }: { scale: number; flip: boolean; anim: AnimName; frame: number }) {
  const cell = scale;
  // beside the sleeping head: to its right normally, mirrored when flipped
  const head = SPRITE.head(anim, frame, flip);
  const left = (flip ? head.cx - 23 : head.cx + 18) * scale;
  const top = (head.upright ? head.top + 4 : head.top + 13) * scale;
  return (
    <div className="pointer-events-none absolute" style={{ left, top }} aria-hidden>
      {DELAYS.map((d) => (
        <svg
          key={d}
          width={5 * cell}
          height={5 * cell}
          shapeRendering="crispEdges"
          className="absolute top-0 left-0 animate-snore [animation-fill-mode:backwards] motion-reduce:animate-none motion-reduce:opacity-70"
          style={{ animationDelay: `${d}s`, filter: "drop-shadow(1px 1px 0 rgba(20,20,40,0.7))" }}
        >
          {Z.flatMap((row, y) =>
            [...row].map((on, x) => (on === "1" ? <rect key={`${x}-${y}`} x={x * cell} y={y * cell} width={cell} height={cell} fill="#dbe8ff" /> : null)),
          )}
        </svg>
      ))}
    </div>
  );
}
