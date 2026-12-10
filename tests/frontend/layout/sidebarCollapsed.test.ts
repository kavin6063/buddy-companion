import { describe, expect, it } from "vitest";
import { parseCollapsed } from "@frontend/components/layout/useSidebarCollapsed";

describe("remembered sidebar state", () => {
  it("is collapsed only when the stored flag is 1", () => {
    expect(parseCollapsed("1")).toBe(true);
    expect(parseCollapsed("0")).toBe(false);
  });
  it("defaults to expanded when nothing or garbage is stored", () => {
    expect(parseCollapsed(null)).toBe(false);
    expect(parseCollapsed("yes")).toBe(false);
  });
});
