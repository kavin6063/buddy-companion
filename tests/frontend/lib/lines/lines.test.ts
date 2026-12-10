import { describe, expect, it } from "vitest";
import raw from "@lines/lines.json";
import { CONTEXTS, validateLines } from "@lib/lines/schema";
import { LINES, pickLine, RecentLines } from "@lib/lines/pick";

const SMALL_TALK = CONTEXTS.slice(0, 12);

describe("the shipped line bank", () => {
  it("passes validation: unique ids, known contexts, ≤ 140 chars, only {name}/{buddy}, ≥ 6 per context", () => {
    expect(validateLines(raw)).toEqual([]);
  });
  it("has at least 100 small-talk lines across at least 12 contexts", () => {
    const st = LINES.filter((l) => SMALL_TALK.some((c) => c === l.ctx));
    expect(st.length).toBeGreaterThanOrEqual(100);
    expect(new Set(st.map((l) => l.ctx)).size).toBeGreaterThanOrEqual(12);
  });
  it("uses at most one emoji per line", () => {
    for (const l of LINES) expect(l.text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0, l.id).toBeLessThanOrEqual(1);
  });
});

describe("validation catches bad banks", () => {
  it("reports duplicates, long text and unknown variables", () => {
    const bad = [
      { id: "click-001", ctx: "click", text: "Hi {user}" },
      { id: "click-001", ctx: "click", text: "x".repeat(141) },
    ];
    const errors = validateLines(bad).join("\n");
    expect(errors).toMatch(/duplicate id click-001/);
    expect(errors).toMatch(/longer than 140/);
    expect(errors).toMatch(/unknown variable \{user\}/);
    expect(errors).toMatch(/context morning has fewer than 6/);
  });
  it("rejects unknown contexts", () => {
    expect(validateLines([{ id: "x", ctx: "nope", text: "hi" }])).not.toEqual([]);
  });
});

describe("pickLine", () => {
  const vars = { name: "Sam", buddy: "Pix" };
  it("never repeats a line inside any window of 20 picks when the pool allows it", () => {
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const recent = new RecentLines();
    const picks = Array.from({ length: 500 }, () => pickLine("click", vars, rng, recent)?.id ?? "");
    const pool = LINES.filter((l) => l.ctx === "click").length;
    const window = Math.min(20, pool);
    for (let i = 0; i + window <= picks.length; i++) expect(new Set(picks.slice(i, i + window)).size).toBe(window);
  });
  it("fills {name} and {buddy}", () => {
    const bank = [{ id: "a", ctx: "click" as const, text: "Hi {name}, I'm {buddy}." }];
    expect(pickLine("click", vars, () => 0, new RecentLines(), bank)?.text).toBe("Hi Sam, I'm Pix.");
  });
  it("skips {name} lines when no name is set, so nothing renders a blank or a double space", () => {
    const recent = new RecentLines();
    for (let i = 0; i < 200; i++) {
      const t = pickLine("morning", { name: "", buddy: "Pix" }, Math.random, recent)?.text ?? "";
      expect(t).not.toMatch(/\{name\}|\s{2}|, !|,\s*\./);
    }
  });
  it("returns null for a context with no usable lines", () => {
    expect(pickLine("click", { name: "", buddy: "" }, Math.random, new RecentLines(), [{ id: "a", ctx: "click", text: "Hi {name}" }])).toBeNull();
  });
});
