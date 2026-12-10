import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOK = resolve(__dirname, "../../scripts/git-hooks/pre-push");

let root: string;
let home: string;
let work: string;
let env: NodeJS.ProcessEnv;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inboxFile = () => join(home, "inbox", "git-push.jsonl");

/** Waits for the detached watcher to write (or not) its line. */
async function waitForInbox(ms: number): Promise<string[]> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (existsSync(inboxFile())) return readFileSync(inboxFile(), "utf8").trim().split("\n");
    await sleep(100);
  }
  return [];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "buddy-hook-"));
  home = join(root, "buddy-home");
  work = join(root, "my-project");
  const bare = join(root, "remote.git");
  env = { ...process.env, BUDDY_HOME: home, GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  mkdirSync(work);
  execFileSync("git", ["init", "--bare", "-b", "main", bare], { env });
  git(work, "init", "-b", "main");
  git(work, "config", "user.email", "t@example.com");
  git(work, "config", "user.name", "Tester");
  git(work, "config", "commit.gpgsign", "false");
  git(work, "remote", "add", "origin", bare);
  // like install-git-hook.sh: hooks live outside .git/hooks
  mkdirSync(join(root, "hooks"));
  writeFileSync(join(root, "hooks", "pre-push"), readFileSync(HOOK));
  chmodSync(join(root, "hooks", "pre-push"), 0o755);
  git(work, "config", "core.hooksPath", join(root, "hooks"));
  writeFileSync(join(work, "a.txt"), "a");
  git(work, "add", ".");
  git(work, "commit", "-m", "one");
  writeFileSync(join(work, "b.txt"), "b");
  git(work, "add", ".");
  git(work, "commit", "-m", "two");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("global pre-push hook", () => {
  it("writes one valid inbox line after a successful push", async () => {
    git(work, "push", "-u", "origin", "main");
    const lines = await waitForInbox(8000);
    expect(lines).toHaveLength(1);
    // the backend reads this line (python/buddy/domain/git/push.py parse_git_push)
    expect(JSON.parse(lines[0])).toMatchObject({ repo: "my-project", branch: "main", remote: "origin", commits: 2 });
  }, 15_000);

  it("writes nothing when the push is rejected", async () => {
    mkdirSync(join(work, ".git", "hooks"), { recursive: true });
    git(work, "push", "-u", "origin", "main");
    await waitForInbox(8000);
    rmSync(join(home, "inbox"), { recursive: true, force: true });

    // a diverging history is rejected as non-fast-forward
    git(work, "reset", "--hard", "HEAD~1");
    writeFileSync(join(work, "c.txt"), "c");
    git(work, "add", ".");
    git(work, "commit", "-m", "diverge");
    const r = spawnSync("git", ["push", "origin", "main"], { cwd: work, env, encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(await waitForInbox(2500)).toEqual([]);
  }, 20_000);

  it("chains the repo's own pre-push hook and propagates its failure", async () => {
    const repoHook = join(work, ".git", "hooks", "pre-push");
    mkdirSync(join(work, ".git", "hooks"), { recursive: true });
    writeFileSync(repoHook, "#!/bin/sh\necho blocked >&2\nexit 1\n");
    chmodSync(repoHook, 0o755);
    const r = spawnSync("git", ["push", "origin", "main"], { cwd: work, env, encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("blocked");
    expect(await waitForInbox(2000)).toEqual([]);
  }, 15_000);
});
