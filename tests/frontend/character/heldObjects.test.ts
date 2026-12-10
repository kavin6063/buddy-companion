import { describe, expect, it } from "vitest";
import { bottleSprite, heldAt, POSES, PROP_BOX, renderProp, type HeldSprite } from "@frontend/components/character/bottleProp";
import { canDrink, heldLook, heldSprite, HELD_LIMITS, pixelize, wrapDeg } from "@frontend/components/character/heldObjects";

const arm = { fill: [200, 30, 40] as const, outline: [20, 20, 20] as const };
/** A solid 4×4 square gripped at its centre. */
const square: HeldSprite = { w: 4, h: 4, data: new Uint8ClampedArray(64).fill(255), grip: { x: 2, y: 2 }, scale: 1 };
const alphaAt = (buf: Uint8ClampedArray, x: number, y: number) => buf[((y - PROP_BOX.y0) * PROP_BOX.w + (x - PROP_BOX.x0)) * 4 + 3];

describe("held object settings", () => {
  it("parses config strings and clamps size and offset", () => {
    expect(heldLook({ held_size: "1.5", held_dx: "-3", held_dy: "7", held_rot: "45" })).toEqual({ size: 1.5, dx: -3, dy: 7, rot: 45 });
    expect(heldLook({ held_size: "99", held_dx: "-100", held_dy: "abc", held_rot: "200" })).toEqual({ size: HELD_LIMITS.size[1], dx: -HELD_LIMITS.offset, dy: 0, rot: -160 });
    expect(heldLook(null)).toEqual({ size: 1, dx: 0, dy: 0, rot: 0 });
  });

  it("rotation wraps around instead of growing forever", () => {
    expect([wrapDeg(195), wrapDeg(-195), wrapDeg(180), wrapDeg(-180), wrapDeg(360)]).toEqual([-165, 165, 180, 180, 0]);
  });

  it("only the bottle can be drunk from; it is drawn from the registry without a canvas", () => {
    expect(canDrink("obj:bottle")).toBe(true);
    expect(canDrink("☕")).toBe(false);
    const b = heldSprite("obj:bottle", 1)!;
    expect(b).toMatchObject({ w: bottleSprite().w, drops: true });
    // emoji need a canvas, so in node they fall back to nothing (the scene still runs)
    expect(heldSprite("☕", 1)).toBeNull();
  });

  it("the battery placards (low sign, charging) are built-in props a held value can name", () => {
    for (const name of ["obj:sign_plug", "obj:battery_charge"]) expect(heldSprite(name, 1)).toMatchObject({ w: 20, h: 24, grip: { x: 9.5, y: 19 } });
  });
});

describe("placing the held object", () => {
  it("moves with the user's offset and grows with the size, gripped at the hand", () => {
    const anim = "show_bottle";
    const [hx, hy] = POSES[anim].hand;
    expect(heldAt(anim, [5, -4])).toEqual([hx + 5, hy - 4]);

    const buf = new Uint8ClampedArray(PROP_BOX.w * PROP_BOX.h * 4);
    renderProp(buf, { anim, shoulder: [40, 34], angle: 0, drops: [], arm: null, held: square, offset: [10, -10] });
    expect(alphaAt(buf, hx + 10, hy - 10)).toBe(255);
    expect(alphaAt(buf, hx + 10 + 3, hy - 10)).toBe(0);

    const big = new Uint8ClampedArray(buf.length);
    renderProp(big, { anim, shoulder: [40, 34], angle: 0, drops: [], arm: null, held: { ...square, scale: 2 }, offset: [10, -10] });
    expect(alphaAt(big, hx + 10 + 3, hy - 10)).toBe(255);
  });

  it("custom avatars get the object without an arm", () => {
    const buf = new Uint8ClampedArray(PROP_BOX.w * PROP_BOX.h * 4);
    renderProp(buf, { anim: "walk_bottle", shoulder: [40, 35], angle: 0, drops: [], arm: null, held: square });
    expect(alphaAt(buf, 40, 35)).toBe(0);
    renderProp(buf, { anim: "walk_bottle", shoulder: [40, 35], angle: 0, drops: [], arm, held: square });
    expect(alphaAt(buf, 40, 35)).toBe(255);
  });
});

describe("pixelize", () => {
  it("snaps alpha to on/off and draws a 1px dark outline around the shape", () => {
    // 3×3 source with only the centre pixel opaque, and one faint pixel that should be dropped
    const src = new Uint8ClampedArray(9 * 4);
    src.set([250, 200, 10, 255], 4 * 4);
    src.set([250, 200, 10, 40], 0);
    const p = pixelize(src, 3, 3);
    expect([p.w, p.h]).toEqual([5, 5]);
    const px = (x: number, y: number) => [...p.data.slice((y * 5 + x) * 4, (y * 5 + x) * 4 + 4)];
    expect(px(2, 2)).toEqual([250, 200, 10, 255]);
    for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]]) expect(px(x, y)).toEqual([18, 19, 22, 255]);
    expect(px(1, 1)[3]).toBe(0); // the faint corner is gone, and diagonals get no outline
  });
});
