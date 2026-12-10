import { describe, expect, it } from "vitest";
import { checkSourceImage } from "@lib/avatars/imageSheet";
import { figure, img } from "./fixtures";

const codes = (c: ReturnType<typeof checkSourceImage>) => [...c.errors, ...c.warnings].map((i) => i.code);

describe("source image rules", () => {
  it("accepts one upright, transparent full-body figure", () => {
    const c = checkSourceImage(figure());
    expect(c.ok).toBe(true);
    expect(codes(c)).toEqual([]);
  });

  it("rejects an image without a transparent background", () => {
    const c = checkSourceImage(img(400, 500, [[0, 0, 400, 500]]));
    expect(c.ok).toBe(false);
    expect(codes(c)).toEqual(["no-alpha"]);
  });

  it("rejects a fully transparent image", () => {
    expect(codes(checkSourceImage(img(400, 500, [])))).toEqual(["empty"]);
  });

  it("rejects a character smaller than the minimum height", () => {
    expect(codes(checkSourceImage(img(400, 500, [[180, 100, 220, 300]])))).toEqual(["too-small"]);
  });

  it("rejects several separate pieces", () => {
    const c = checkSourceImage(img(800, 500, [[100, 40, 200, 460], [500, 40, 600, 460]]));
    expect(codes(c)).toContain("many-parts");
    expect(c.ok).toBe(false);
  });

  it("warns about a wide figure and one cut off at the bottom, without rejecting them", () => {
    const c = checkSourceImage(img(1200, 500, [[100, 100, 1100, 500]]));
    expect(c.ok).toBe(true);
    expect(codes(c)).toEqual(["wide", "cut-off"]);
  });
});
