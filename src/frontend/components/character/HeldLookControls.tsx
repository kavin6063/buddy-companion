import { Button, Icon, I, Muted } from "../ui";
import { DEFAULT_LOOK, HELD_LIMITS, wrapDeg, type HeldLook } from "./heldObjects";

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Size −/+, position nudges and rotation for the held object (the avatar-wide look, saved in config). */
export function HeldLookControls({ value, onChange }: { value: HeldLook; onChange: (v: HeldLook) => void }) {
  const [lo, hi] = HELD_LIMITS.size;
  const o = HELD_LIMITS.offset;
  const size = (d: number) => onChange({ ...value, size: round1(Math.min(hi, Math.max(lo, value.size + d))) });
  const nudge = (dx: number, dy: number) =>
    onChange({ ...value, dx: Math.min(o, Math.max(-o, value.dx + dx)), dy: Math.min(o, Math.max(-o, value.dy + dy)) });
  const turn = (d: number) => onChange({ ...value, rot: wrapDeg(value.rot + d) });
  const btn = "grid size-9 place-items-center p-0 text-[15px] font-extrabold";
  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-bold text-muted">Size</span>
        <div className="flex items-center gap-1.5" role="group" aria-label="Size">
          <Button className={btn} aria-label="Smaller" disabled={value.size <= lo} onClick={() => size(-0.1)}>
            <Icon as={I.minus} />
          </Button>
          <output className="w-12 text-center font-comic text-[17px]">{value.size.toFixed(1)}×</output>
          <Button className={btn} aria-label="Bigger" disabled={value.size >= hi} onClick={() => size(0.1)}>
            <Icon as={I.plus} />
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-bold text-muted">Position</span>
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Position">
          <span />
          <Button className={btn} aria-label="Move up" onClick={() => nudge(0, -2)}><Icon as={I.up} /></Button>
          <span />
          <Button className={btn} aria-label="Move left" onClick={() => nudge(-2, 0)}><Icon as={I.left} /></Button>
          <Button className={btn} aria-label="Centre on the hand" onClick={() => onChange({ ...value, dx: 0, dy: 0 })}><Icon as={I.center} /></Button>
          <Button className={btn} aria-label="Move right" onClick={() => nudge(2, 0)}><Icon as={I.arrowRight} /></Button>
          <span />
          <Button className={btn} aria-label="Move down" onClick={() => nudge(0, 2)}><Icon as={I.down} /></Button>
          <span />
        </div>
        <Muted className="text-[11px]">
          {value.dx > 0 ? "+" : ""}
          {value.dx}, {value.dy > 0 ? "+" : ""}
          {value.dy} px
        </Muted>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-bold text-muted">Rotate</span>
        <div className="flex items-center gap-1.5" role="group" aria-label="Rotate">
          <Button className={btn} aria-label="Rotate left" onClick={() => turn(-15)}>
            <Icon as={I.rotateLeft} />
          </Button>
          <output className="w-12 text-center font-comic text-[17px]">{value.rot}°</output>
          <Button className={btn} aria-label="Rotate right" onClick={() => turn(15)}>
            <Icon as={I.rotateRight} />
          </Button>
        </div>
        <input
          type="range"
          aria-label="Rotation"
          className="w-full accent-[var(--color-brand)]"
          min={-180}
          max={180}
          step={5}
          value={value.rot}
          onChange={(e) => onChange({ ...value, rot: Number(e.target.value) })}
        />
      </div>
      <Button variant="ghost" className="self-end" onClick={() => onChange(DEFAULT_LOOK)}>
        Reset
      </Button>
    </div>
  );
}
