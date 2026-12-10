# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Maintainer handbook (`MAINTAINING.md`), `GOVERNANCE.md` and `SUPPORT.md`.
- Repository automation: PR area labels, a welcome for first-time contributors, stale handling for `status: needs info`, CodeQL scanning and label sync from `.github/labels.json`.
- Contributor guide, code of conduct, security policy, issue and pull request templates.
- A *Release* workflow: pushing a `v*` tag builds the `.dmg` and attaches it to a draft GitHub Release.
- README screenshots and a demo GIF.

### Fixed
- CI now runs on `macos-latest` (the previous runner label is no longer available).

### Security
- Updated vulnerable dependencies: `cross-spawn` 7.1.2, `react-router` / `react-router-dom` 7.18.7, `minimatch` 11.0.12 (via `typescript-eslint` 8.75), `opentelemetry-api` 1.46.1 and the Rust `cookie` crate 0.18.3.

## [2.2.0] - 2026-12-10

First public release.

### Added
- The desktop buddy: an always-on-top pixel-art character that hangs from a web, swings across the screen, naps when you're idle and works on a laptop while a coding app is in front. Two suits (classic and noir) plus custom avatars.
- Tasks, reminders and alarms in one model, with repeats, interval reminders, snooze and late-alert policies.
- A chat agent on a local LLM through Ollama (`qwen3:4b-instruct` by default) that manages tasks and habits, with memory, voice input and spoken replies.
- The nudge gatekeeper, Do Not Disturb, the morning briefing and "welcome back".
- Battery, headphones and music, weather and mood awareness.
- Habits with streaks, rule-based suggestions and automation recipes.
- The git push cheer and the Developer activity heatmap.
- CSV and Markdown import and export.
- `install.sh` for setup, development, building and installing.

[Unreleased]: https://github.com/kavin6063/buddy-companion/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/kavin6063/buddy-companion/releases/tag/v2.2.0
