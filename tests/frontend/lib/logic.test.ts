import { describe, expect, it } from "vitest";
import { canonicalRelative, numberFromWords, parseWhen, toRRule } from "@lib/ai/time";
import { repeatSlotAfter } from "@lib/actions/schedule";
import { scheduleAt, parseRule } from "@lib/actions/input";

const NOW = new Date(2026, 9, 24, 14, 0); // Sat 24 Oct 2026 14:00 local

describe("parseWhen", () => {
  it("parses relative phrases", () => {
    expect(parseWhen("in 2 hours", NOW)!.getTime()).toBe(NOW.getTime() + 2 * 3_600_000);
    expect(parseWhen("in 30 minutes", NOW)!.getTime()).toBe(NOW.getTime() + 30 * 60_000);
    const t = parseWhen("tomorrow at 9am", NOW)!;
    expect([t.getDate(), t.getHours()]).toEqual([25, 9]);
    const f = parseWhen("friday 17:30", NOW)!;
    expect([f.getDay(), f.getHours(), f.getMinutes()]).toEqual([5, 17, 30]);
  });
  it("understands spoken durations: number words, after, from now, later", () => {
    const min = (n: number) => NOW.getTime() + n * 60_000;
    expect(parseWhen("in one minute", NOW)!.getTime()).toBe(min(1));
    expect(parseWhen("in two minutes", NOW)!.getTime()).toBe(min(2));
    expect(parseWhen("after five minutes", NOW)!.getTime()).toBe(min(5));
    expect(parseWhen("forty five minutes from now", NOW)!.getTime()).toBe(min(45));
    expect(parseWhen("an hour later", NOW)!.getTime()).toBe(min(60));
    expect(parseWhen("in twenty-five mins", NOW)!.getTime()).toBe(min(25));
  });
  it("understands seconds", () => {
    expect(parseWhen("in 30 seconds", NOW)!.getTime()).toBe(NOW.getTime() + 30_000);
    expect(parseWhen("in thirty secs", NOW)!.getTime()).toBe(NOW.getTime() + 30_000);
    expect(parseWhen("a second from now", NOW)!.getTime()).toBe(NOW.getTime() + 1000);
    expect(parseWhen("ten seconds later", NOW)!.getTime()).toBe(NOW.getTime() + 10_000);
  });
  it("rolls bare past times to tomorrow", () => {
    const d = parseWhen("9am", NOW)!;
    expect([d.getDate(), d.getHours()]).toEqual([25, 9]);
  });
  it("parses ISO local strings and rejects junk", () => {
    expect(parseWhen("2026-10-26T08:15", NOW)!.getHours()).toBe(8);
    expect(parseWhen("", NOW)).toBeNull();
    expect(parseWhen("whenever", NOW)).toBeNull();
  });
});

describe("canonicalRelative", () => {
  it("rewrites spoken durations into the form the parsers read", () => {
    expect(canonicalRelative("remind me in one minute to stretch")).toBe("remind me in 1 minute to stretch");
    expect(canonicalRelative("one hour from now")).toBe("in 1 hour");
    expect(canonicalRelative("in half an hour")).toBe("in half an hour");
  });
  it("leaves other number words alone", () => {
    expect(canonicalRelative("call mom at five")).toBe("call mom at five");
    expect(canonicalRelative("buy two apples in the evening")).toBe("buy two apples in the evening");
    expect(canonicalRelative("one day at a time")).toBe("one day at a time");
  });
  it("reads number words", () => {
    expect([numberFromWords("five"), numberFromWords("Forty-Five"), numberFromWords("sixty"), numberFromWords("sixty one"), numberFromWords("seventy"), numberFromWords("some")]).toEqual([5, 45, 60, 61, null, null]);
  });
});

describe("recurrence", () => {
  it("maps words to RRULEs", () => {
    expect(toRRule("weekdays")).toBe("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    expect(toRRule("every monday")).toBe("FREQ=WEEKLY;BYDAY=MO");
    expect(toRRule("none")).toBeNull();
  });
  it("computes the next occurrence", () => {
    const anchor = new Date(2026, 9, 24, 9);
    const s = scheduleAt(anchor, parseRule("FREQ=DAILY"), 0);
    expect(s.kind === "repeat" && repeatSlotAfter(s, anchor)?.getTime()).toBe(new Date(2026, 9, 25, 9).getTime());
  });
});
