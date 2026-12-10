import { describe, expect, it } from "vitest";
import { burst, emit, fpsFor, MAX_LIVE, newEmitter, placement, POOL_SIZE, step } from "@frontend/components/character/accessories/emitter";

const head = { cx: 32, top: 6, bottom: 39, upright: true };
const src = { head, frameW: 64 };
const live = (e: ReturnType<typeof newEmitter>) => e.pool.filter((p) => p.alive);

describe("pooled particle emitter (PRD Tier 2 §2.4)", () => {
  it("never grows past the pool or a type's cap", () => {
    const e = newEmitter();
    for (let t = 0; t < 5000; t += 50) emit(e, src, { notes: true, rain: true }, t, () => 0.5);
    expect(e.pool).toHaveLength(POOL_SIZE);
    expect(live(e).filter((p) => p.type === "rain").length).toBeLessThanOrEqual(MAX_LIVE.rain);
    expect(live(e).filter((p) => p.type === "notes").length).toBeLessThanOrEqual(MAX_LIVE.notes);
  });
  it("notes come from the crown every 0.7-1.1 s and fade out in 1.5 s", () => {
    const e = newEmitter();
    emit(e, src, { notes: true, rain: false }, 0, () => 0.5);
    expect(live(e)).toHaveLength(1);
    expect(live(e)[0].y).toBeLessThan(head.top);
    emit(e, src, { notes: true, rain: false }, 500, () => 0.5);
    expect(live(e)).toHaveLength(1);
    emit(e, src, { notes: true, rain: false }, 950, () => 0.5);
    expect(live(e)).toHaveLength(2);
    const first = live(e)[0];
    expect(placement(first, 1400).alpha).toBeLessThan(0.2);
    expect(placement(first, 1400).y).toBeLessThan(first.y - 15);
    step(e, 1600);
    expect(live(e)).toHaveLength(1);
  });
  it("rain falls from above the sprite and dies after 0.6 s", () => {
    const e = newEmitter();
    emit(e, src, { notes: false, rain: true }, 0, () => 0.5);
    const p = live(e)[0];
    expect(p.y).toBeLessThan(0);
    expect(placement(p, 600).y).toBeCloseTo(p.y + 24);
    step(e, 601);
    expect(live(e)).toHaveLength(0);
  });
  it("a heart burst gives three hearts, a sparkle burst five", () => {
    const e = newEmitter();
    burst(e, "hearts", 32, 6, 0, () => 0.5);
    burst(e, "sparkle", 32, 6, 0, () => 0.5);
    expect(live(e).filter((p) => p.type === "hearts")).toHaveLength(3);
    expect(live(e).filter((p) => p.type === "sparkle")).toHaveLength(5);
  });
  it("rain needs 15 fps, notes 10, nothing 0", () => {
    expect(fpsFor({ notes: true, rain: true }, true)).toBe(15);
    expect(fpsFor({ notes: true, rain: false }, false)).toBe(10);
    expect(fpsFor({ notes: false, rain: false }, false)).toBe(0);
  });
});
