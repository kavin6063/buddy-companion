import { describe, expect, it } from "vitest";
import { setPendingSheet, takePendingSheet } from "@frontend/services/pendingSheet";

describe("pending sheet handoff", () => {
  it("hands the generated sheet over exactly once", () => {
    setPendingSheet({ dataUrl: "data:image/png;base64,AAAA", name: "miles" });
    expect(takePendingSheet()).toEqual({ dataUrl: "data:image/png;base64,AAAA", name: "miles" });
    expect(takePendingSheet()).toBeNull();
  });
});
