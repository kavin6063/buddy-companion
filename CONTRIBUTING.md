# Contributing to Buddy

Thanks for helping make Buddy better! Bug reports, ideas, docs fixes, new sprites and code are all welcome. This guide covers how to get set up, how the code is organised and what a good pull request looks like.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Looking for help rather than contributing? See [SUPPORT.md](SUPPORT.md). How decisions are made is in [GOVERNANCE.md](GOVERNANCE.md), and how the repository is run (triage, labels, reviews, releases) is in [MAINTAINING.md](MAINTAINING.md).

## Ways to contribute

- **Report a bug.** Open an issue with the *Bug report* form. Include your macOS version, how you run Buddy (`tauri dev` or the installed app) and the relevant lines from `~/.buddy/logs/*.jsonl`.
- **Suggest a feature.** Use the *Feature request* form, or start a thread in [Discussions](https://github.com/kavin6063/buddy-companion/discussions) if the idea is still taking shape.
- **Pick up an issue.** Issues labelled [`good first issue`](https://github.com/kavin6063/buddy-companion/labels/good%20first%20issue) are small and well scoped; [`help wanted`](https://github.com/kavin6063/buddy-companion/labels/help%20wanted) ones are bigger. Comment on the issue before you start so nobody duplicates work.
- **Improve the docs.** Typos, clearer setup steps and troubleshooting tips are always useful.

For anything security-related, please don't open a public issue; see [SECURITY.md](SECURITY.md).

## Getting set up

You need macOS 12+, Xcode Command Line Tools, Node.js 20+, Rust (via rustup), [uv](https://docs.astral.sh/uv/) and [Ollama](https://ollama.com).

```bash
git clone https://github.com/<you>/buddy-companion.git
cd buddy-companion
./install.sh          # checks prerequisites, installs dependencies, pulls the models
./install.sh dev      # runs the app (npm run tauri dev)
```

Development uses its own data folder, `~/.buddy-dev`, so it never touches an installed Buddy's data in `~/.buddy`.

## How the code is organised

| Layer | Path | What lives there |
| --- | --- | --- |
| Webview | `src/` | React 19 + TypeScript: dashboard pages, the overlay and the character. No business logic, no database access: it talks to the backend over HTTP and a WebSocket. |
| Rust shell | `src-tauri/` | OS-level things only: the overlay window and click-through, active-window and idle queries, the tray, global shortcuts, voice, notifications, and starting the Python backend. |
| Backend | `python/buddy/` | The whole backend: FastAPI + SQLite. `domain/` is pure logic (no I/O), `apps/<feature>/` holds services and routers, `infrastructure/` everything that touches the world (SQL, Ollama, macOS commands). |
| Tests | `tests/`, `python/tests/` | Vitest for the webview and scripts, pytest for the backend. |

## Coding guidelines

The linters enforce most of this, and the codebase is kept at **zero errors and zero warnings**.

**TypeScript**
- No `any`, no `as` type assertions (`as const` is fine), no non-null `!`. Narrow with type guards or a Zod `parse`.
- Data from outside (HTTP, WebSocket, Tauri events, `localStorage`, imported files) is `unknown` until validated.
- Prefer string-literal unions to enums. Exported functions declare their return type.
- Keep files under 300 lines; split by responsibility. One component per file.
- Styling is Tailwind v4 with the tokens in `src/frontend/styles/theme.css`. Reuse the primitives in `components/ui` and don't add ad-hoc colours.
- The UI reaches the backend only through `src/frontend/services/api.ts`.

**Python**
- ruff (line length 170) and mypy `--strict` must be clean.
- `domain/` stays pure: no I/O, no `sqlite3`, and domains never import each other. SQL lives only in `infrastructure/db/repositories/`.
- Raise a `DomainError` subclass at boundaries; never swallow errors silently.
- **Schema changes are new migration files** in `python/buddy/infrastructure/db/migrations/` (next number onward). Never edit a migration that has shipped.
- Settings are declared once, in `python/buddy/domain/config/defaults.json`.

**Tests**
- Every new pure function gets a test, named after the behaviour it checks.
- Bug fixes start with a failing test that reproduces the bug.
- Backend tests are hermetic: in-memory SQLite, a frozen clock and a scripted Ollama. Tests that need a real model go in `python/tests/live/` (run with `LIVE=1`).
- If you change the chat agent (prompts, tools, model), run the agent eval: `LIVE=1 uv run --directory python pytest tests/live/test_agent_eval.py -s`.

## Before you open a pull request

```bash
npm run verify     # eslint + tsc + vitest + ruff + mypy + pytest
```

It must pass. For UI changes, also run the app and check the change works, and attach a screenshot or short clip to the PR.

## Pull request process

1. Fork the repo and create a branch from `main` (`fix/alarm-snooze`, `feat/new-suit`...).
2. Keep each PR focused on one change. Large refactors are easier to land if you open an issue first.
3. Write commit messages in the imperative mood ("Add weekly habit view"), with a short body explaining *why* when it isn't obvious.
4. Fill in the pull request template: what changed, why, and how you tested it.
5. CI runs the same checks as `npm run verify`, plus a production build and `cargo check`. A maintainer reviews once it's green.
6. Update `CHANGELOG.md` under **Unreleased** for anything users will notice.

## Releases

Maintainers bump the version with `npm run version:set <x.y.z>`, move the *Unreleased* changelog entries under the new version and push a `v<x.y.z>` tag. The *Release* workflow builds the `.dmg` and attaches it to a draft GitHub Release. The full checklist is in [MAINTAINING.md](MAINTAINING.md#8-releases).

## Questions?

Ask in [Discussions](https://github.com/kavin6063/buddy-companion/discussions). Thanks for contributing! 🕷️
