import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { analyzeSprite, LEGACY_ROWS, SPRITE_SPEC } from "@lib/avatars/analyzeSprite";

const DIR = path.resolve(__dirname, "../../../../assets/characters/buddy");
const load = (suit: string) => PNG.sync.read(fs.readFileSync(path.join(DIR, suit, "sprites.png")));
const codes = (r: ReturnType<typeof analyzeSprite>) => [...r.errors, ...r.warnings].map((i) => i.code);
const W = SPRITE_SPEC.frameWidth;
const cell = (anim: string, frame: number) => ({ ox: frame * W, oy: SPRITE_SPEC.animations[anim].row * W });

describe("analyzeSprite", () => {
  it.each(["classic", "noir"])("rates the shipped %s sheet as good with no issues", (suit) => {
    const r = analyzeSprite(load(suit));
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.verdict).toBe("good");
    expect(r.score).toBe(100);
  });

  it("rejects the wrong size", () => {
    const r = analyzeSprite({ width: 128, height: 64, data: new Uint8Array(128 * 64 * 4) });
    expect(r.verdict).toBe("bad");
    expect(codes(r)).toEqual(["size"]);
  });

  it("accepts a legacy 17-row sheet with a warning instead of an error", () => {
    const img = load("classic");
    const height = LEGACY_ROWS * W;
    const legacy = { width: img.width, height, data: img.data.subarray(0, img.width * height * 4) };
    const r = analyzeSprite(legacy);
    expect(r.verdict).toBe("good");
    expect(codes(r)).toEqual(["legacy-rows"]);
    expect(Object.keys(r.frames)).not.toContain("hang_happy");
  });

  it("accepts a sheet from before the swinging rows (24 rows) with the same warning", () => {
    const img = load("classic");
    const height = 24 * W;
    const older = { width: img.width, height, data: img.data.subarray(0, img.width * height * 4) };
    const r = analyzeSprite(older);
    expect(r.verdict).toBe("good");
    expect(codes(r)).toEqual(["legacy-rows"]);
    expect(Object.keys(r.frames)).toContain("hang_happy");
    expect(Object.keys(r.frames)).not.toContain("swing");
  });

  it("still accepts a sheet with one extra last row (the retired 28-row layout) and ignores that row", () => {
    const img = load("classic");
    const rowBytes = img.width * W * 4;
    const data = new Uint8Array(img.data.length + rowBytes);
    data.set(img.data);
    data.set(img.data.subarray(0, rowBytes), img.data.length); // the extra row holds pixels, like the old book pose did
    const r = analyzeSprite({ width: img.width, height: img.height + W, data });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.verdict).toBe("good");
    expect(Object.keys(r.frames)).toHaveLength(Object.keys(SPRITE_SPEC.animations).length);
  });

  it("rejects a sheet two rows taller than the layout", () => {
    const img = load("classic");
    const height = img.height + 2 * W;
    const r = analyzeSprite({ width: img.width, height, data: new Uint8Array(img.width * height * 4) });
    expect(codes(r)).toEqual(["size"]);
  });

  it("rejects a sheet with no transparency", () => {
    const img = load("classic");
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    const r = analyzeSprite(img);
    expect(r.verdict).toBe("bad");
    expect(codes(r)).toContain("no-alpha");
  });

  it("rejects an erased frame and names it", () => {
    const img = load("classic");
    const { ox, oy } = cell("walk", 2);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) img.data[((oy + y) * img.width + ox + x) * 4 + 3] = 0;
    const r = analyzeSprite(img);
    expect(r.verdict).toBe("bad");
    expect(r.errors).toEqual([expect.objectContaining({ code: "empty-frame", anim: "walk", frame: 2 })]);
  });

  it("warns about anti-aliased (semi-transparent) pixels", () => {
    const img = load("classic");
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] && ((i - 3) / 4) % 7 === 0) img.data[i] = 128;
    const r = analyzeSprite(img);
    expect(r.verdict).toBe("good");
    expect(codes(r)).toContain("semi-alpha");
    expect(r.score).toBeLessThan(100);
  });

  it("warns when a grounded frame floats above the ground line", () => {
    const img = load("classic");
    const { ox, oy } = cell("idle", 1);
    const shift = 6;
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++)
        for (let c = 0; c < 4; c++) {
          const src = y + shift < W ? ((oy + y + shift) * img.width + ox + x) * 4 + c : -1;
          img.data[((oy + y) * img.width + ox + x) * 4 + c] = src < 0 ? 0 : img.data[src];
        }
    const r = analyzeSprite(img);
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "ground", anim: "idle", frame: 1 }));
  });

  it("warns about static animations and stray pixels in unused cells", () => {
    const img = load("classic");
    const { oy } = cell("work", 0);
    for (let f = 1; f < SPRITE_SPEC.animations.work.frames; f++)
      for (let y = 0; y < W; y++) img.data.copy(img.data, ((oy + y) * img.width + f * W) * 4, ((oy + y) * img.width) * 4, ((oy + y) * img.width + W) * 4);
    const jump = cell("jump", 4);
    img.data[((jump.oy + 30) * img.width + jump.ox + 30) * 4 + 3] = 255;
    const r = analyzeSprite(img);
    expect(codes(r)).toEqual(expect.arrayContaining(["static", "unused-cell"]));
  });
});
