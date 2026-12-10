# Maintaining Buddy

This is the maintainer handbook: the rules and routines for running the [buddy-companion](https://github.com/kavin6063/buddy-companion) repository. It is written for maintainers and triagers. Contributors should start with [CONTRIBUTING.md](CONTRIBUTING.md); how decisions are made is in [GOVERNANCE.md](GOVERNANCE.md).

Buddy currently has one maintainer, [@kavin6063](https://github.com/kavin6063). The targets below are written for that reality and should be revisited if the team grows.

## Contents

1. [Principles](#1-principles)
2. [Roles](#2-roles)
3. [The rules on `main`](#3-the-rules-on-main)
4. [Issue triage](#4-issue-triage)
5. [Labels](#5-labels)
6. [Reviewing pull requests](#6-reviewing-pull-requests)
7. [Dependencies](#7-dependencies)
8. [Releases](#8-releases)
9. [Security response](#9-security-response)
10. [Automation inventory](#10-automation-inventory)
11. [Community](#11-community)
12. [Maintenance checklist](#12-maintenance-checklist)

## 1. Principles

- **Local-first and private.** Buddy has no account, no cloud and no telemetry. Data stays in `~/.buddy` (installed app) or `~/.buddy-dev` (development), and the only server is the app's own sidecar on `127.0.0.1`. A change that adds a network call needs an explicit opt-in setting and documentation of what is sent and where. Telemetry is not accepted.
- **Small, focused pull requests.** One change per PR. Large refactors start as an issue or a Discussion.
- **Bugs start with a failing test.** A fix lands together with the test that reproduces the bug.
- **Zero warnings.** ESLint, `tsc`, ruff and mypy (strict) are clean across the whole codebase, and stay that way. `npm run verify` must pass on every PR.
- **Kindness.** Contributors give their time for free. Thank them, explain decisions, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## 2. Roles

| Role | Who | Can do |
| --- | --- | --- |
| **Contributor** | Anyone who opens an issue, a Discussion or a PR | Report bugs, propose features, submit changes. |
| **Triager** | A trusted contributor given the GitHub *Triage* role | Label, assign, close and reopen issues and PRs, mark duplicates. Cannot merge or change settings. |
| **Maintainer** | Listed in [`.github/CODEOWNERS`](.github/CODEOWNERS) | Everything a triager can do, plus review, merge, release, handle security reports and change repository settings. |

### Becoming a maintainer

There is no application form. A contributor becomes a maintainer when:

1. they have made sustained, high-quality contributions over several months (code, reviews, triage or docs),
2. they know the project's principles and coding rules and follow them in their own work,
3. an existing maintainer nominates them and the maintainers agree (see [GOVERNANCE.md](GOVERNANCE.md)).

The new maintainer is added to `.github/CODEOWNERS` in a PR and given *Maintain* (or *Admin*) access. A triager is usually the step before that. Maintainers who step away move to an "emeritus" mention in the README and are removed from CODEOWNERS.

## 3. The rules on `main`

`main` is always releasable. Branch protection enforces:

| Setting | Value |
| --- | --- |
| Pull request required before merging | Yes, with **0** required approvals (sole maintainer) |
| Required status check | `Lint, typecheck and test` (the CI job); the branch does not need to be up to date first (strict off) |
| Include administrators | Yes: the rules apply to the maintainer too |
| Linear history | Required |
| Conversation resolution | Required before merging |
| Force pushes | Not allowed |
| Branch deletion | Not allowed |

Repository settings that go with it: merge methods are **squash** and **rebase** (merge commits off), and head branches are deleted after merge.

### How the maintainer lands a change

The maintainer follows the same path as everyone else:

1. Create a branch from `main` (`fix/alarm-snooze`, `feat/new-suit`, `docs/...`).
2. Open a PR and fill in the template.
3. Wait for CI (`Lint, typecheck and test`) to go green and resolve every review conversation.
4. **Squash and merge** with a clean title and message (see below).

Never force-push `main`, and never disable branch protection to get a change in. If CI is broken on `main`, fix it in a PR.

### Commit and PR titles

- Imperative mood, short, no trailing period: `Add weekly habit view`, `Fix snooze on repeating alarms`.
- A Conventional Commits prefix is optional but welcome: `feat:`, `fix:`, `docs:`, `chore:` (also `refactor:`, `test:`, `ci:`).
- The squash commit message keeps the *why* when it isn't obvious, and a `Closes #123` line when the PR fixes an issue.

## 4. Issue triage

### The flow

1. **New.** Bug reports and feature requests come in through the issue forms, which add the `triage` label automatically. Blank issues are disabled; questions are pointed to Discussions.
2. **First look.** Read it, check for duplicates, and try to reproduce a bug on the latest version.
3. **Missing information?** Ask for exactly what is missing (macOS version, how Buddy is run, log lines from `~/.buddy/logs/*.jsonl`, steps) and add `status: needs info`. When the reporter replies, remove `status: needs info` and carry on triaging (add `status: ready` once it is accepted); otherwise the stale workflow will still mark and close it while it is waiting on you.
4. **Classify.** Add one type label, one or more `area:` labels and a `priority:` label. Remove `triage`.
5. **Decide.** Either accept it (`status: ready`, plus `good first issue` or `help wanted` if it suits an outside contributor) or close it with a short, polite reason.

### Response targets

These are goals for a volunteer, solo-maintained project, not promises:

| What | Target |
| --- | --- |
| First response to a new issue or PR | within about **1 week** |
| Security report acknowledgement | within a few days, as [SECURITY.md](SECURITY.md) promises (see [section 9](#9-security-response)) |
| `priority: high` bug | worked on before new features |

If you are going to be away, say so in a pinned Discussion rather than leaving people waiting in silence.

### When to close

| Reason | Label | What to write |
| --- | --- | --- |
| Already reported | `duplicate` | Link the original issue. |
| Not a bug, not reproducible or off-topic | `invalid` | Explain what was checked. |
| Out of scope or against the principles (for example, cloud sync or telemetry) | `wontfix` | Explain why, and thank the reporter. |
| No reply after `status: needs info` | `stale` (automatic) | The stale workflow marks the issue after **30 days** without activity and closes it **14 days** later with a note that it can be reopened with the missing details. |
| A question rather than a bug | `question` | Convert it to a Discussion. |

### Good first issues

An issue gets `good first issue` only if:

- the change is small and touches one area (a few files at most),
- the expected outcome is clear and testable,
- it needs no design decision and no schema migration,
- it does not need Ollama or a specific Mac setup to verify, where possible.

How to write one:

- **Context:** what the user sees today and why it matters.
- **Goal:** what should happen instead.
- **Pointers:** the files to start from (for example `src/frontend/components/actions/ActionRow.tsx`) and the test file to extend.
- **Done when:** the acceptance criteria, including "`npm run verify` passes".

## 5. Labels

| Label | Meaning | Applied |
| --- | --- | --- |
| **Type** | | |
| `bug` | Something doesn't work as documented | By the bug report form |
| `enhancement` | New feature or improvement | By the feature request form |
| `documentation` | Docs only | By the labeler on PRs where every changed file is Markdown or under `docs/**` (a code PR with a `CHANGELOG.md` entry does not get it); by hand on issues |
| `question` | A question, usually moved to Discussions | By hand |
| `security` | Security hardening (not vulnerability reports: those go through [SECURITY.md](SECURITY.md)) | By hand |
| `accessibility` | A barrier for people with disabilities | By hand |
| **Area** | | |
| `area: overlay` | The character and overlay: `src/frontend/components/character/**`, `src/frontend/overlay/**`, `src/frontend/Overlay.tsx`, `assets/**`, `scripts/gen-sprites.mjs` | By the labeler on PRs; by hand on issues |
| `area: tasks` | Tasks, reminders and alarms: `src/frontend/components/actions/**`, `python/buddy/apps/actions/**`, `python/buddy/domain/actions/**` | Same |
| `area: chat` | The chat agent: `src/frontend/components/chat/**`, `python/buddy/apps/chat/**`, `python/buddy/domain/chat/**` | Same |
| `area: backend` | The Python sidecar: `python/**` | Same |
| `area: shell` | The Rust shell: `src-tauri/**` | Same |
| `area: setup` | Install, scripts and CI: `install.sh`, `scripts/**`, `.github/workflows/**` | Same |
| **Priority** | | |
| `priority: high` | Data loss, a crash, a broken install or a security-adjacent bug; affects most users | By hand |
| `priority: medium` | A real bug or valuable feature with a workaround | By hand |
| `priority: low` | Polish, edge cases, nice-to-have | By hand |
| **Status** | | |
| `triage` | New, not yet looked at | By the issue forms |
| `status: needs info` | Waiting for the reporter | By hand |
| `status: blocked` | Waiting on something else (an upstream fix, another PR, a decision) | By hand |
| `status: ready` | Accepted and clear enough to work on | By hand |
| `stale` | `status: needs info` with no activity (issues 30 days, PRs 60 days) | By the stale workflow |
| **Community** | | |
| `good first issue` | Small, well scoped, good for a first contribution (criteria in [section 4](#good-first-issues)) | By hand |
| `help wanted` | Accepted, and the maintainer would welcome someone else taking it | By hand |
| **Other** | | |
| `dependencies` | Dependency updates (with `javascript`, `rust`, `python:uv` or `github_actions`) | By Dependabot |
| `duplicate`, `invalid`, `wontfix` | Reasons for closing ([section 4](#when-to-close)) | By hand |

Keep the label set small. Add a new label only when an existing one can't express the need, and document it here in the same PR.

The labels themselves (names, colours, descriptions) are defined in [`.github/labels.json`](.github/labels.json). The *Sync labels* workflow applies that file to the repository whenever it changes on `main`, and can be run by hand from the Actions tab. It creates or updates labels and never deletes one. To apply it from a terminal instead (needs `gh` and `jq`):

```bash
jq -c '.[]' .github/labels.json | while read -r l; do
  gh label create "$(jq -r .name <<<"$l")" --color "$(jq -r .color <<<"$l")" \
    --description "$(jq -r .description <<<"$l")" --force
done
```

## 6. Reviewing pull requests

### Checklist

- [ ] **Scope:** one focused change that matches the PR description. Unrelated edits go in their own PR.
- [ ] **Tests:** new behaviour is tested; a bug fix includes the failing test that reproduces it.
- [ ] **CI green:** `Lint, typecheck and test` passes (`npm run verify`, the production build, `cargo check`, `bash -n install.sh`).
- [ ] **Privacy:** no new network calls or telemetry. A network feature must be opt-in, off by default and documented.
- [ ] **Migrations:** schema changes are a new, numbered migration file; shipped migrations are never edited.
- [ ] **Architecture:** the layering rules in [CONTRIBUTING.md](CONTRIBUTING.md#coding-guidelines) hold (no business logic in the webview, `domain/` stays pure, SQL only in repositories).
- [ ] **Docs and changelog:** README or docs updated where behaviour changed; `CHANGELOG.md` has an entry under **Unreleased** for anything users will notice.
- [ ] **UI changes:** a screenshot or short clip is attached, and the change was checked in the running app.
- [ ] **Chat agent changes** (prompts, tools, model): the agent eval was run and its result is in the PR.

### Tone and requesting changes

- Thank the contributor first. Be specific and kind; review the code, not the person.
- Separate what must change from suggestions: prefix optional comments with "nit:" or "optional:".
- Explain *why* a change is needed and link the rule (CONTRIBUTING, this file) when there is one.
- Use **Request changes** only for blocking problems. For small fixes, offer to push them yourself (with "Allow edits by maintainers" enabled) rather than going through another round.
- If a PR has to be declined, say why, and thank the author for the work.
- A PR labelled `status: needs info` is marked `stale` after 60 days without activity but never closed automatically. Close it by hand if the author is gone, with a thank-you; it can always be reopened.

### Merging

- **Squash and merge** is the default. Rewrite the squash title and message into a clean, imperative summary; delete noise like "fix typo" commits from the body.
- Use **Rebase and merge** only for a PR whose commits are each meaningful and clean.
- **Credit contributors.** When you change or finish someone's work, keep them as the author or add a `Co-authored-by: Name <email>` trailer. Release notes generated by GitHub list contributors automatically; mention first-time contributors when you publish a release.

## 7. Dependencies

Dependabot ([`.github/dependabot.yml`](.github/dependabot.yml)) checks four ecosystems **monthly**:

| Ecosystem | Directory | Open PR limit | Majors | Grouping |
| --- | --- | --- | --- | --- |
| npm | `/` | 3 | ignored | minor + patch in one PR |
| cargo | `/src-tauri` | 3 | ignored | minor + patch in one PR |
| uv | `/python` | 3 | ignored | minor + patch in one PR |
| GitHub Actions | `/` | default | updated | not grouped |

How to handle them:

- **Security updates first.** Once Dependabot alerts and security updates are turned on ([section 10](#repository-security-settings)), alerts and security PRs are reviewed before anything else in the queue.
- **Grouped PRs:** if CI is green, skim the changelogs of the larger bumps, run the app once for Tauri, React or FastAPI changes, then squash-merge. If one package in the group breaks CI, comment on the grouped PR to drop that package (`@dependabot ignore <dependency name>`, or `@dependabot ignore <dependency name> minor version` / `patch version` to skip just that bump) or fix it by hand in a separate PR, and let the rest of the group through.
- **Major versions** are ignored on purpose because they usually need code changes. Upgrade them by hand, one major upgrade per PR, with the code changes, the tests and a changelog entry.
- Don't let Dependabot PRs pile up: the open-PR limit of 3 means an unmerged PR blocks the next ones.

## 8. Releases

### Versioning

Buddy follows [Semantic Versioning](https://semver.org/), interpreted for a desktop app:

| Bump | When |
| --- | --- |
| **Major** (`3.0.0`) | Breaking changes to user data or compatibility: a migration that can't be rolled back safely, dropped import/export formats, a raised minimum macOS version, removed features. |
| **Minor** (`2.3.0`) | New features and backwards-compatible migrations. |
| **Patch** (`2.2.1`) | Bug fixes and security fixes only. |

### Release checklist

1. Make sure `main` is green and the open `priority: high` bugs are fixed or consciously deferred.
2. For releases with new migrations, rehearse the upgrade on a copy of real data: quit `npm run tauri dev`, run `npm run data:dev-from-prod` (the development database becomes a copy of production), start `tauri dev` again and check that everything is there. [docs/releasing.md](docs/releasing.md) covers the data folders, local installs and rolling back; for publishing a release, this checklist is the procedure.
3. On a branch (`release/vX.Y.Z`):
   - In `CHANGELOG.md`, move the **Unreleased** entries under a new `## [X.Y.Z] - YYYY-MM-DD` heading and leave an empty **Unreleased** section.
   - Run `npm run version:set X.Y.Z` (updates `package.json`, `tauri.conf.json`, `Cargo.toml` and `pyproject.toml`).
   - Update README screenshots if the UI changed visibly.
   - Run `npm run verify`.
4. Open a PR titled `Release X.Y.Z`, wait for CI, squash-merge.
5. Tag the merge commit on `main` and push the tag:
   ```bash
   git switch main && git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
   Tags are not covered by branch protection, so check you are tagging the right commit.
6. The *Release* workflow ([`.github/workflows/release.yml`](.github/workflows/release.yml)) runs `npm run verify` and `npm run app:build`, then attaches the `.dmg` to a **draft** GitHub Release with generated notes.
7. Edit the draft: put the changelog section at the top, keep the generated contributor list, thank first-time contributors, and repeat the install note below.
8. Publish the release, and announce it in the *Announcements* Discussion category.

**The app is not code-signed or notarized yet** (that needs an Apple Developer identity). Every release note must tell users how to open an unsigned app on macOS. The current build is for Apple silicon only.

## 9. Security response

Reports come in privately through GitHub's [private vulnerability reporting](https://github.com/kavin6063/buddy-companion/security/advisories/new), as described in [SECURITY.md](SECURITY.md). If one arrives in a public issue, hide or delete the sensitive details, thank the reporter, and ask them to use the private form.

| Step | Target |
| --- | --- |
| Acknowledge the report | within a few days, as [SECURITY.md](SECURITY.md) promises |
| Confirm or reject it, and agree on a disclosure date with the reporter | as soon as possible after acknowledging |
| Fix and disclose | aim for within **90 days** of the report, on a date agreed with the reporter |

Process:

1. Work on the fix in the advisory's **temporary private fork**, not in a public branch.
2. Add a test that covers the vulnerability.
3. Merge the fix and ship it in a **patch release** (section 8).
4. Publish the GitHub Security Advisory with affected and fixed versions. Request a CVE from GitHub through the advisory when the issue is real and affects released versions.
5. Credit the reporter in the advisory and the release notes, unless they prefer to stay anonymous.

## 10. Automation inventory

### Workflows and bots

| Automation | Defined in | What it does |
| --- | --- | --- |
| **CI** | `.github/workflows/ci.yml` | On pushes to `main`, pull requests and manual runs: job `Lint, typecheck and test` on `macos-latest` runs `npm ci`, `npm run verify`, `npm run build`, `cargo check` and `bash -n install.sh`. Required for merging. |
| **Release** | `.github/workflows/release.yml` | On a `v*` tag: `npm run verify`, `npm run app:build`, uploads the `.dmg` and attaches it to a draft release with generated notes. |
| **Dependabot** | `.github/dependabot.yml` | Monthly update PRs for npm, cargo, uv and GitHub Actions ([section 7](#7-dependencies)). |
| **Labeler** | `.github/workflows/labeler.yml` + `.github/labeler.yml` | Adds `area:` and `documentation` labels to PRs by the paths they touch ([section 5](#5-labels)). Runs on `pull_request_target` and must never check out or run PR code. |
| **Welcome** | `.github/workflows/welcome.yml` | Posts a fixed welcome message on a first-time author's first issue or PR, pointing to CONTRIBUTING and the Code of Conduct. Also on `pull_request_target`; never checks out PR code. |
| **Stale** | `.github/workflows/stale.yml` | Daily. Only touches items labelled `status: needs info`: issues go `stale` after 30 days and close 14 days later; PRs go `stale` after 60 days and are never closed. Exempt: `priority: high`, `security`, `status: blocked`, `good first issue`, `help wanted`. An update on a `stale` item removes both `stale` and `status: needs info`; a reply that comes before the item went stale does not, so remove `status: needs info` by hand ([section 4](#the-flow)). |
| **CodeQL** | `.github/workflows/codeql.yml` | Static security analysis of JavaScript/TypeScript, Python and the workflow files on pushes to `main`, PRs and weekly; results appear under **Security → Code scanning**. The Rust shell is not covered. This is CodeQL's *advanced setup*: *default setup* must stay off in **Settings → Code security**, or the uploads are rejected. |
| **Issue forms** | `.github/ISSUE_TEMPLATE/` | Structured bug and feature forms that add `triage`; blank issues off. |
| **CODEOWNERS** | `.github/CODEOWNERS` | Requests a review from `@kavin6063` on every PR. |
| **Sync labels** | `.github/workflows/labels.yml` + `.github/labels.json` | `labels.json` is the canonical list of labels, colours and descriptions; the workflow creates or updates them when the file changes on `main`, or on a manual run (it never deletes labels). Keep the file in step with [section 5](#5-labels). |

### Repository security settings

| Setting | Status |
| --- | --- |
| Private vulnerability reporting | On |
| Dependabot alerts | On |
| Dependabot security updates | On |
| Secret scanning | On |
| Secret scanning push protection | On |
| CodeQL default setup | Off, and must stay off (the CodeQL workflow is the advanced setup) |

These live in **Settings → Code security** (Dependabot alerts and security updates can also be toggled with `gh api -X PUT|DELETE repos/kavin6063/buddy-companion/vulnerability-alerts` and `.../automated-security-fixes`). Update this table when a setting changes.

## 11. Community

### Discussions

Issues are for actionable bugs and accepted feature requests. Everything else goes to [Discussions](https://github.com/kavin6063/buddy-companion/discussions):

| Category | Use it for |
| --- | --- |
| Announcements | Releases and project news (maintainers only) |
| Q&A | Setup and usage questions; mark the answer that solved it |
| Ideas | Features that are still taking shape; promote to an issue once agreed |
| Show and tell | Custom avatars, suits, recipes and setups |
| General | Everything else |

Convert issues that are really questions into Discussions, and turn an Idea into an issue once it is clear and accepted.

### Enforcing the Code of Conduct

The [Code of Conduct](CODE_OF_CONDUCT.md) applies in issues, PRs, Discussions and any other project space. Reports go to the maintainer privately. Respond within 7 days, keep the reporter's identity confidential, and follow the Code of Conduct's enforcement ladder:

1. **Correction:** a private, written explanation of what was inappropriate.
2. **Warning:** a warning with consequences for continued behaviour.
3. **Temporary ban** from interacting with the project.
4. **Permanent ban.**

Use GitHub's tools as needed: hide comments, lock conversations, and block users from the repository. Keep a short private note of each action taken.

### Sustainability

Maintaining is a volunteer effort and it is fine to go slowly.

- It is fine to say no to features that don't fit, and to close issues you won't get to.
- Label work you would welcome help on `help wanted` instead of carrying it alone.
- Take breaks. Post a short note in Discussions if responses will be slower for a while.
- Automate repetitive work (labels, stale issues, dependency updates) rather than doing it by hand.

## 12. Maintenance checklist

| When | What |
| --- | --- |
| **Weekly** | Triage new issues (`triage` label) and Discussions; reply to open PRs; check that CI on `main` is green. |
| **Monthly** | Review the Dependabot PRs and, once alerts are on, any security alerts; review items labelled `stale` before the workflow closes them; check that `good first issue` and `help wanted` issues are still accurate. |
| **Per release** | Follow the [release checklist](#release-checklist); update `CHANGELOG.md`, README screenshots and the install note for the unsigned app. |
| **Yearly** | Re-read this file, [GOVERNANCE.md](GOVERNANCE.md), [SUPPORT.md](SUPPORT.md), [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md); review branch protection and repository settings against [section 3](#3-the-rules-on-main) and [section 10](#10-automation-inventory); review `.github/CODEOWNERS` and repository access; plan any major dependency upgrades. |
