import { describe, expect, it } from "vitest";
import { clampToViewport } from "@frontend/components/chat/useDraggable";

const view = { w: 1000, h: 800 };
const win = { w: 360, h: 440 };

describe("dragging the chat window", () => {
  it("leaves a position that is already on screen alone", () => {
    expect(clampToViewport({ x: 300, y: 200 }, win, view)).toEqual({ x: 300, y: 200 });
  });
  it("stops at every screen edge so the window can always be dragged back", () => {
    expect(clampToViewport({ x: -500, y: -500 }, win, view)).toEqual({ x: 8, y: 8 });
    expect(clampToViewport({ x: 5000, y: 5000 }, win, view)).toEqual({ x: 632, y: 352 });
  });
  it("pins a window larger than the screen to the top-left margin", () => {
    expect(clampToViewport({ x: 400, y: 400 }, { w: 1200, h: 900 }, view)).toEqual({ x: 8, y: 8 });
  });
});
