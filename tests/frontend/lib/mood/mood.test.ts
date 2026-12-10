import { describe, expect, it } from "vitest";
import { MoodController, moodFor, moodForSay, PRIORITY } from "@lib/mood/mood";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("moodFor", () => {
  it("maps bus events to moods", () => {
    expect(moodFor("task.completed")?.push?.mood).toBe("happy");
    expect(moodFor("habit.logged")?.push?.mood).toBe("happy");
    expect(moodFor("git.pushed")?.push?.mood).toBe("happy");
    expect(moodFor("habit.streak_broken")?.push?.mood).toBe("sad");
    expect(moodFor("task.overdue")?.push?.mood).toBe("alert");
    expect(moodFor("task.created")).toBeNull();
    expect(moodFor("time.daily")).toBeNull();
  });
  it("keeps focus sessions low priority for their whole length", () => {
    const c = moodFor("focus.started", { minutes: 50 })!;
    expect(c.push).toMatchObject({ mood: "thinking", priority: PRIORITY.focus, source: "focus", ms: 50 * 60_000 });
    expect(moodFor("focus.started", { minutes: "junk" })!.push!.ms).toBe(25 * 60_000);
    expect(moodFor("focus.ended")!.clear).toEqual(["focus"]);
  });
  it("maps say hints, defaulting to happy", () => {
    expect(moodForSay("alert").push!.mood).toBe("alert");
    expect(moodForSay(undefined).push!.mood).toBe("happy");
  });
});

describe("MoodController", () => {
  it("is neutral with nothing active, and moods expire", () => {
    const c = clock();
    const m = new MoodController(c.now);
    expect(m.current()).toBe("neutral");
    m.apply(moodFor("task.completed"));
    expect(m.current()).toBe("happy");
    c.advance(3001);
    expect(m.current()).toBe("neutral");
  });

  it("higher priority interrupts, and the lower one resumes after it ends", () => {
    const c = clock();
    const m = new MoodController(c.now);
    m.apply(moodFor("focus.started", { minutes: 25 }));
    expect(m.current()).toBe("thinking");
    m.apply(moodFor("task.overdue"));
    expect(m.current()).toBe("alert");
    c.advance(4001);
    expect(m.current()).toBe("thinking");
  });

  it("a lower priority push doesn't override a higher one", () => {
    const c = clock();
    const m = new MoodController(c.now);
    m.apply(moodFor("habit.streak_broken"));
    m.apply(moodFor("user.idle"));
    expect(m.current()).toBe("sad");
  });

  it("same priority: the most recent wins", () => {
    const c = clock();
    const m = new MoodController(c.now);
    m.apply(moodForSay("alert"));
    c.advance(10);
    m.apply(moodFor("task.completed"));
    expect(m.current()).toBe("happy");
  });

  it("a source replaces its own slot; clear ends it", () => {
    const c = clock();
    const m = new MoodController(c.now);
    m.apply(moodFor("chat.thinking"));
    expect(m.current()).toBe("thinking");
    m.apply(moodFor("chat.reply"));
    expect(m.current()).toBe("talk");
    m.apply(moodFor("chat.success"));
    expect(m.current()).toBe("happy");
    m.apply(moodFor("chat.done"));
    expect(m.current()).toBe("neutral");
    m.apply(moodFor("user.idle"));
    m.apply(moodFor("user.back"));
    expect(m.current()).toBe("curious");
  });

  it("repeated pushes inside the cooldown extend instead of restarting", () => {
    const c = clock();
    const m = new MoodController(c.now, 1500);
    m.apply(moodFor("task.completed")); // until +3000
    c.advance(1000);
    m.apply(moodFor("task.completed")); // within cooldown: extend to +4000 from start
    c.advance(2500); // t = 3500 from start
    expect(m.current()).toBe("happy");
    c.advance(600); // t = 4100
    expect(m.current()).toBe("neutral");
  });
});

describe("working in a coding app", () => {
  it("types on the laptop while the app is in front, and stops when it isn't", () => {
    const c = new MoodController(clock().now);
    c.apply(moodFor("app.work"));
    expect(c.current()).toBe("working");
    c.apply(moodFor("app.other"));
    expect(c.current()).toBe("neutral");
  });

  it("lets a reaction play over the laptop, then goes back to typing", () => {
    const t = clock();
    const c = new MoodController(t.now);
    c.apply(moodFor("app.work"));
    c.apply(moodFor("task.completed"));
    expect(c.current()).toBe("happy");
    t.advance(3500);
    expect(c.current()).toBe("working");
  });

  it("dozes off over the laptop when the user goes idle", () => {
    const c = new MoodController(clock().now);
    c.apply(moodFor("app.work"));
    c.apply(moodFor("user.idle"));
    expect(c.current()).toBe("sleepy");
  });
});
