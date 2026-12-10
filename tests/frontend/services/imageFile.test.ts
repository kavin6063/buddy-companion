import { describe, expect, it } from "vitest";
import { dataUrlBytes } from "@frontend/services/imageFile";

describe("data URL bytes", () => {
  it("decodes the base64 payload of a data URL", () => {
    expect([...dataUrlBytes("data:image/png;base64,iVBORw==")]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
