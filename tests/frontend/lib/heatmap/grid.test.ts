import { describe, expect, it } from "vitest";
import { calendarGrid } from "@lib/heatmap/grid";

describe("the shared calendar grid", () => {
  it("lays out whole weeks, Sunday on top, with nothing after today", () => {
    const g = calendarGrid("2026-11-19", 2, (key, today) => ({ key, today })); // a Thursday
    expect(g.columns).toHaveLength(2);
    expect(g.columns[0][0]?.key).toBe("2026-11-08");
    expect(g.columns[1][4]).toEqual({ key: "2026-11-19", today: true });
    expect(g.columns[1][5]).toBeNull();
  });
});

