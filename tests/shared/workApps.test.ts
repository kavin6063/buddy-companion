import { describe, expect, it } from "vitest";
import { isWorkApp, WORK_APPS } from "@shared/workApps";

describe("coding apps", () => {
  it("recognises VS Code and Cursor by their macOS app names, in any case", () => {
    for (const name of ["Code", "Visual Studio Code", "Cursor", "cursor", " Code "]) expect(isWorkApp(name), name).toBe(true);
  });

  it("counts channel builds as their base app", () => {
    for (const name of ["Code - Insiders", "Cursor Nightly", "Zed Preview", "Android Studio (Beta)"]) expect(isWorkApp(name), name).toBe(true);
  });

  it("recognises every app on the list", () => {
    for (const name of WORK_APPS) expect(isWorkApp(name), name).toBe(true);
  });

  it("ignores other apps, near-misses and empty names", () => {
    for (const name of ["Safari", "Finder", "Codex", "Cursorless", "Slack", "", "   "]) expect(isWorkApp(name), name).toBe(false);
  });
});
