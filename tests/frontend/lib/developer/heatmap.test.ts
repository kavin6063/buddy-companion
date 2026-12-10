import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildGrid, formatDay, formatDuration, levelFor, parseDayKey, WEEKDAY_LABELS, type DayTime, type HeatCell, type Thresholds } from "@lib/developer/heatmap";

const T: Thresholds = [1800, 7200, 14400];
const day = (d: string, activeS: number, codingS = 0): DayTime => ({ day: d, activeS, codingS });
const cells = (columns: (HeatCell | null)[][]): HeatCell[] => columns.flat().filter((c): c is HeatCell => c !== null);

describe("levelFor", () => {
  it("is 0 without time and one more for each cut point passed", () => {
    expect([0, -5, 1, 1800, 1801, 7200, 7201, 14400, 14401, 99999].map((s) => levelFor(s, T))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe("formatDuration", () => {
  it("shows seconds, minutes, then hours with zero-padded minutes", () => {
    expect([0, 45, 59.6, 60, 719, 3599, 3600, 7500, 36000 + 59].map(formatDuration)).toEqual(["0s", "45s", "1m", "1m", "11m", "59m", "1h 00m", "2h 05m", "10h 00m"]);
  });
});

describe("day keys", () => {
  it("parses to noon local time and formats as a short date", () => {
    const d = parseDayKey("2026-10-27");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 27, 12]);
    expect(formatDay("2026-10-27")).toBe("Tue, 27 Oct");
  });
});

describe("buildGrid", () => {
  const TODAY = "2026-10-27"; // a Tuesday
  const grid = buildGrid(TODAY, [day("2026-10-27", 600), day("2026-10-26", 20000, 9000), day("2026-01-05", 3600)], T, "active");

  it("is 53 weeks of 7 days, oldest week first, Sunday on top", () => {
    expect(grid.columns).toHaveLength(53);
    expect(grid.columns.every((c) => c.length === 7)).toBe(true);
    expect(grid.columns[0][0]?.day).toBe("2025-10-26"); // the Sunday 52 weeks before today's week
    expect(parseDayKey(grid.columns[0][0]?.day ?? "").getDay()).toBe(0);
  });

  it("puts today in the last column on its weekday and leaves the rest of the week empty", () => {
    const last = grid.columns[52];
    expect(last[2]).toMatchObject({ day: TODAY, today: true });
    expect(last.slice(3)).toEqual([null, null, null, null]);
    expect(cells(grid.columns).filter((c) => c.today)).toHaveLength(1);
  });

  it("has one cell for every day up to today, each a day after the last", () => {
    const all = cells(grid.columns);
    expect(all).toHaveLength(52 * 7 + 3);
    for (let i = 1; i < all.length; i++) expect(parseDayKey(all[i].day).getTime() - parseDayKey(all[i - 1].day).getTime()).toBeGreaterThan(0);
    expect(new Set(all.map((c) => c.day)).size).toBe(all.length);
  });

  it("shades days by the chosen metric and leaves untracked days at 0", () => {
    const byDay = new Map(cells(grid.columns).map((c) => [c.day, c]));
    expect(byDay.get("2026-10-27")).toMatchObject({ level: 1, activeS: 600 });
    expect(byDay.get("2026-10-26")?.level).toBe(4);
    expect(byDay.get("2026-10-25")?.level).toBe(0);
    const coding = new Map(cells(buildGrid(TODAY, [day("2026-10-26", 20000, 9000)], T, "coding").columns).map((c) => [c.day, c]));
    expect(coding.get("2026-10-26")).toMatchObject({ level: 3, activeS: 20000, codingS: 9000 });
  });

  it("labels each month where it starts, without crowding the first column", () => {
    const labels = grid.months.map((m) => m.label);
    expect(labels.slice(-3)).toEqual(["Aug", "Sep", "Oct"]);
    expect(new Set(labels).size).toBe(labels.length);
    expect(grid.months[0].column).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < grid.months.length; i++) expect(grid.months[i].column - grid.months[i - 1].column).toBeGreaterThanOrEqual(3);
  });

  it("labels Monday, Wednesday and Friday rows", () => {
    expect(WEEKDAY_LABELS).toEqual([null, "Mon", null, "Wed", null, "Fri", null]);
  });

  it("works for a short range too", () => {
    const g = buildGrid(TODAY, [], T, "active", 4);
    expect(g.columns).toHaveLength(4);
    expect(cells(g.columns).every((c) => c.level === 0)).toBe(true);
  });
});

describe("buildGrid across daylight-saving changes", () => {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/New_York"; // 8 Nov 2026 clocks go back, 8 Mar 2026 forward: a 23 h and a 25 h day inside the range
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it("never skips or repeats a calendar day", () => {
    const g = buildGrid("2026-11-15", [], T, "active");
    const keys = cells(g.columns).map((c) => c.day);
    expect(new Set(keys).size).toBe(keys.length);
    for (let i = 1; i < keys.length; i++) {
      const a = parseDayKey(keys[i - 1]);
      const b = parseDayKey(keys[i]);
      expect(Math.round((b.getTime() - a.getTime()) / 3_600_000 / 24)).toBe(1);
    }
    expect(keys).toContain("2026-03-08");
    expect(keys).toContain("2026-11-01");
    expect(keys.at(-1)).toBe("2026-11-15");
  });

  it("keeps every week starting on a Sunday", () => {
    const g = buildGrid("2026-11-15", [], T, "active");
    for (const col of g.columns) expect(parseDayKey(col[0]?.day ?? "").getDay()).toBe(0);
  });
});
