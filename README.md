<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="Buddy" width="112" />

# Buddy

**A pixel-art desktop companion for macOS that keeps your day on track, entirely on your own machine.**

A little character hangs from a web at the top of your screen, swings across it now and then and reacts to what you do.
Behind it is a full dashboard for tasks, reminders, alarms, habits and automations, with a chat that runs on a local LLM.

[![CI](https://github.com/kavin6063/buddy-companion/actions/workflows/ci.yml/badge.svg)](https://github.com/kavin6063/buddy-companion/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-e53935.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
![Platform](https://img.shields.io/badge/platform-macOS%2012%2B-111?logo=apple)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Ollama](https://img.shields.io/badge/AI-Ollama%20(local)-000?logo=ollama)
![Local first](https://img.shields.io/badge/data-100%25%20local-2e7d32)

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Build](#build-and-install) · [Architecture](#architecture) · [Privacy](#data-and-privacy) · [FAQ](#troubleshooting)

<br />

<img src="docs/screenshots/demo.gif" alt="Demo: the buddy greets you, shows the briefing, reacts to a poke and swings in with a water-bottle reminder" width="520" />

</div>

---

## Why Buddy?

Most productivity apps live in a tab you forget to open. Buddy lives **on your desktop**: it greets you in the morning, acts out your reminders, nudges you when a habit streak is at risk and cheers when you push code. It stays out of the way the rest of the time.

- 🔒 **Private by design.** No account, no cloud, no telemetry. Your data is one SQLite file on your Mac, and the AI runs on [Ollama](https://ollama.com).
- 🧠 **A chat that does things.** Ask *"remind me to call the dentist tomorrow at 10"* and it creates the reminder. It asks when something is unclear, and the app, not the model, works out the exact time.
- 🤫 **Polite.** Every unprompted line goes through one gatekeeper: priorities, quiet hours, full-screen detection, daily caps and Do Not Disturb.

## Features

| | |
| --- | --- |
| 🕷️ **The buddy** | A transparent, always-on-top overlay character. It hangs, swings across the screen, naps when you're idle and opens a laptop when a coding app is in front. Clicks pass through everywhere except the buddy itself. |
| 🎨 **Suits and avatars** | Two built-in suits (classic red & blue, noir black & red) theme both the character and the dashboard. You can also bring your own sprite sheet as a custom avatar. |
| ✅ **Tasks, reminders and alarms** | One model for all three: one-off or repeating, interval reminders within active hours, snooze, and late-alert policies. The buddy acts out each alert holding the task's emoji or a hand-drawn prop. |
| 💬 **Local AI chat** | Runs on `qwen3:4b-instruct` with native tool calls. It creates and edits tasks, logs habits, answers questions and remembers facts you tell it (embeddings via `nomic-embed-text`). Voice input uses Apple's on-device speech recognition, and replies can be read aloud. |
| 🌅 **Briefing and nudges** | A morning briefing when you sit down and a "welcome back" after a break. Rule-based suggestions cover overdue tasks and streaks at risk. Type `shh`, `shh for 1 hour` or `/shh` for quiet. |
| 🔋 **Senses** | Battery warnings and a cheer when you plug in. Headphones and music detection. Local weather, so the buddy grabs an umbrella, scarf or sunglasses. An optional daily mood check-in. |
| 🔥 **Habits** | Daily or weekly habits with streaks, best times and gentle reminders. |
| ⚙️ **Automation recipes** | *When* something happens (a time of day, a task done, a habit logged, a git push), *if* it matches, the buddy *does* something: create a task, notify, open a URL or say a line. |
| 🚀 **Git push cheer** | An optional global pre-push hook makes the buddy celebrate every `git push`. |
| 📊 **Developer heatmap** | A GitHub-style year of time at the computer and in coding apps, with streaks. Only seconds per day are stored, never app names. |
| 📦 **Import and export** | Tasks and habits as CSV or Markdown. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/dashboard-home.png" alt="Home dashboard" /><p align="center"><b>Home</b>: today at a glance, quick add, focus timer and suggestions</p></td>
    <td width="50%"><img src="docs/screenshots/tasks.png" alt="Tasks and reminders" /><p align="center"><b>Tasks &amp; reminders</b>: tasks, reminders and alarms in one list</p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/habits.png" alt="Habits" /><p align="center"><b>Habits</b>: streaks, the last 7 days and usual times</p></td>
    <td><img src="docs/screenshots/developer.png" alt="Developer activity heatmap" /><p align="center"><b>Developer</b>: a year of activity as a heatmap</p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/recipes.png" alt="Automation recipes" /><p align="center"><b>Recipes</b>: when → if → do automations</p></td>
    <td><img src="docs/screenshots/mood.png" alt="Mood tracking" /><p align="center"><b>Mood</b>: one tap a day, with trends and patterns</p></td>
  </tr>
</table>

### Switching avatars

Pick a suit in **Settings → Look**. It restyles the desktop character and the whole dashboard at once.

<p align="center">
  <img src="docs/screenshots/buddy-classic.png" alt="The buddy in the classic suit" width="45%" />
  <img src="docs/screenshots/buddy-noir.png" alt="The buddy in the noir suit" width="45%" />
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/settings-look.png" alt="Look settings with the classic suit" /><p align="center"><b>Classic</b> suit</p></td>
    <td width="50%"><img src="docs/screenshots/settings-look-noir.png" alt="Look settings with the noir suit" /><p align="center"><b>Noir</b> suit</p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/dashboard-home-noir.png" alt="Home dashboard in the noir suit" /><p align="center">The dashboard in <b>noir</b></p></td>
    <td><img src="docs/screenshots/settings-ai.png" alt="AI model settings" /><p align="center"><b>Settings → AI</b>: pick or pull any Ollama model</p></td>
  </tr>
</table>

> The screenshots use sample data on a fresh database.

## Quick start

> **Requirements:** macOS 12 or newer, Xcode Command Line Tools, Node.js 20+, Rust (stable, via rustup), [uv](https://docs.astral.sh/uv/) and [Ollama](https://ollama.com). `install.sh` checks all of them for you.

```bash
git clone https://github.com/kavin6063/buddy-companion.git
cd buddy-companion
./install.sh          # check prerequisites, install dependencies, pull the AI models
./install.sh dev      # run Buddy in development
```

The buddy appears at the top of your screen. Open the dashboard from the menu bar icon; <kbd>⌘</kbd><kbd>⇧</kbd><kbd>Space</kbd> opens the command bar.

### `install.sh`

```text
./install.sh [setup|dev|build|install|check] [--yes] [--no-models] [-h|--help]
```

| Command | What it does |
| --- | --- |
| `setup` *(default)* | Checks the prerequisites, runs `npm ci` and `uv sync --directory python`, starts `ollama serve` if Ollama isn't answering, and pulls the two models |
| `dev` | Installs the dependencies if they're missing, makes sure Ollama is up, then runs `npm run tauri dev` |
| `build` | Runs `npm run app:build` and prints the paths of the built `.app` and `.dmg` |
| `install` | Runs `npm run app:install`: builds and installs `/Applications/Buddy.app` |
| `check` | Reports each prerequisite with its version, or the command that installs it. Changes nothing |

| Option | Effect |
| --- | --- |
| `--yes` | Installs missing tools for you: `brew install` for Node.js, uv and Ollama (when Homebrew is present), and rustup's official installer for Rust. Without it the script never installs system tools; it prints the command to run and stops |
| `--no-models` | Skips starting Ollama and pulling the models |
| `-h`, `--help` | Shows the usage |

<details>
<summary><b>Manual setup</b> (the same steps by hand)</summary>

```bash
xcode-select --install                                           # once
brew install node uv ollama
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust

npm ci
uv sync --directory python

brew services start ollama          # or open the Ollama app
ollama pull qwen3:4b-instruct       # chat, about 2.5 GB (any model with native tool calling works)
ollama pull nomic-embed-text        # memory embeddings

npm run tauri dev
```

`npm run tauri dev` starts Vite on http://localhost:1420 and opens the native windows (the overlay and the dashboard) as **Buddy Dev**. The Rust shell starts the Python backend itself.

</details>

## Build and install

```bash
./install.sh build      # or: npm run app:build
./install.sh install    # or: npm run app:install
```

- `app:build` freezes the Python backend into one executable (PyInstaller), then runs a release `tauri build`. The output goes to `src-tauri/target/release/bundle/`: `macos/Buddy.app` and `dmg/Buddy_<version>_<arch>.dmg`.
- `app:install` builds, backs up `~/.buddy`, installs `/Applications/Buddy.app` and opens it. `npm run app:install -- --no-build` reinstalls the last build.
- PyInstaller builds for the machine it runs on: Apple silicon gives `aarch64`, Intel gives `x86_64`.

> [!NOTE]
> The app isn't code-signed or notarized, so macOS blocks it on first launch. Right-click `Buddy.app` and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/Buddy.app`.

## Architecture

Three layers in one repository. The webview draws everything and holds no business logic. The Rust shell handles the OS. A Python sidecar is the whole backend.

```mermaid
flowchart LR
    subgraph App["Buddy.app"]
        direction TB
        UI["<b>Webview</b><br/>React 19 + TypeScript<br/>dashboard · overlay · character"]
        Shell["<b>Rust shell</b> (Tauri 2)<br/>overlay window · tray · hotkeys<br/>voice · notifications"]
        Py["<b>Python sidecar</b><br/>FastAPI + SQLite<br/>scheduler · chat agent · nudges · recipes"]
    end
    UI -- "HTTP + WebSocket<br/>(127.0.0.1, per-launch token)" --> Py
    UI -- "Tauri commands" --> Shell
    Shell -- "spawns and supervises" --> Py
    Py -- "chat, embeddings" --> Ollama[("Ollama<br/>local LLM")]
    Py -. "opt-in forecast" .-> Meteo[("Open-Meteo")]
    Py --> DB[("buddy.db<br/>~/.buddy")]
```

| Layer | Path | Stack |
| --- | --- | --- |
| Webview | `src/` | React 19, TypeScript (strict), Tailwind v4, Zod, Vite |
| Shell | `src-tauri/` | Rust, Tauri 2, a Swift speech helper |
| Backend | `python/` | Python 3.12, FastAPI, sqlite3, Pydantic, uv |
| Assets | `assets/`, `scripts/` | Generated pixel sprite sheets, sounds, build and install scripts |
| Tests | `tests/`, `python/tests/` | Vitest, pytest (hermetic: in-memory SQLite, frozen clock, scripted Ollama) |

## Development

| Command | What it does |
| --- | --- |
| `npm run tauri dev` | The full app in development (Vite on :1420, the Rust shell, the Python backend) |
| `npm run dev` | Vite only, in a browser (no overlay, tray or Tauri APIs) |
| `npm run verify` | Lint, typecheck, Vitest and the Python checks: run it before every pull request |
| `npm test` | Vitest |
| `npm run lint` / `npm run typecheck` | ESLint over `src` and `tests` / `tsc --noEmit` |
| `npm run py:verify` | ruff, ruff format check, mypy (strict) and pytest for the backend |
| `npm run py:dev` | Run the Python backend by hand on `~/.buddy-dev` |
| `npm run sprites` | Regenerate the character sprite sheets from `scripts/gen-sprites.mjs` |
| `npm run git-hook:install` | Install the global pre-push hook for the git push cheer (`git-hook:uninstall` removes it) |
| `npm run data:backup` | Copy the production database into `~/.buddy/backups/` |
| `npm run data:dev-from-prod` | Make the development database a copy of production (quit `tauri dev` first) |
| `npm run data:restore -- <file>` | Put a backup back as the production database |

Live tests against a real Ollama are slow and not part of `verify`: `LIVE=1 uv run --directory python pytest tests/live -s`.

<details>
<summary><b>Keyboard shortcuts</b></summary>

All of them can be changed in **Settings → Shortcuts**.

| Shortcut | Default | Works |
| --- | --- | --- |
| Open the command bar | <kbd>⌘</kbd><kbd>⇧</kbd><kbd>Space</kbd> | anywhere |
| Speak to Buddy (press again to stop and send) | <kbd>⌘</kbd><kbd>⇧</kbd><kbd>M</kbd> | anywhere |
| Do Not Disturb on / off | <kbd>⌘</kbd><kbd>⌥</kbd><kbd>D</kbd> | anywhere |
| Close the chat (also cancels listening or a voice reply) | <kbd>Esc</kbd> | chat window |
| Microphone on / off | <kbd>⌥</kbd><kbd>M</kbd> | chat window |
| Voice replies on / off | <kbd>⌥</kbd><kbd>V</kbd> | chat window |

</details>

## Data and privacy

- **Local only.** The installed app keeps its data in `~/.buddy`, and `npm run tauri dev` uses `~/.buddy-dev`, so development never touches your real data. `BUDDY_HOME` overrides both.
- Each folder holds the SQLite database (`buddy.db`), JSONL logs (`logs/`) and backups (`backups/`). The database is backed up before every schema migration and before `npm run app:install`.
- Chat, memory and embeddings run on your local Ollama. The backend listens on `127.0.0.1` only and requires a per-launch token.
- **One opt-in network service:** weather uses [Open-Meteo](https://open-meteo.com), and only after you turn it on and set a city. It looks the city name up once, then fetches the forecast with coordinates rounded to 2 decimals.
- Voice input uses Apple's on-device speech recognition. Audio goes to Apple only if you enable *Use Apple's servers if needed* in Settings → Voice.

## Troubleshooting

<details>
<summary><b>"Can't reach Ollama" or the chat doesn't answer</b></summary>

```bash
curl -s http://127.0.0.1:11434/api/version
ollama list
brew services start ollama   # or open the Ollama app
```

Then retry from Settings in the dashboard. Ollama's own log is `~/.ollama/logs/server.log`.
</details>

<details>
<summary><b>Port 1420 is already in use</b></summary>

Vite needs that exact port. Find the old dev server with `lsof -i tcp:1420` and stop it.
</details>

<details>
<summary><b><code>cargo: command not found</code></b></summary>

rustup installs into `~/.cargo/bin`, which a fresh shell may not have on its PATH yet. Run `. "$HOME/.cargo/env"` or open a new terminal (`install.sh` adds it for you).
</details>

<details>
<summary><b>The microphone or speech recognition doesn't work</b></summary>

macOS asks the first time you use voice. If you declined, allow Buddy in System Settings → Privacy & Security → Microphone and → Speech Recognition. The chat also offers an Open Settings button.
</details>

<details>
<summary><b>Music detection asks for Automation access</b></summary>

Detecting the playing app uses AppleScript. Allow Buddy in System Settings → Privacy & Security → Automation, or turn music app detection off in Settings → Audio.
</details>

<details>
<summary><b>The app won't open after installing</b></summary>

It's unsigned: right-click it and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/Buddy.app`.
</details>

<details>
<summary><b>Where are the logs?</b></summary>

`~/.buddy/logs/*.jsonl` (installed app) or `~/.buddy-dev/logs/*.jsonl` (development), for example `tail -f ~/.buddy/logs/chat.jsonl`.
</details>

## Contributing

Contributions of all sizes are welcome: bug reports, ideas, docs, sprites and code. 🕷️

- Read the **[contributing guide](CONTRIBUTING.md)** for setup, the code layout, coding guidelines and the pull request process.
- Looking for a place to start? Try an issue labelled [`good first issue`](https://github.com/kavin6063/buddy-companion/labels/good%20first%20issue) or [`help wanted`](https://github.com/kavin6063/buddy-companion/labels/help%20wanted).
- Questions and ideas go to [Discussions](https://github.com/kavin6063/buddy-companion/discussions); bugs and feature requests to [Issues](https://github.com/kavin6063/buddy-companion/issues/new/choose).
- Found a security problem? Please report it privately, as described in [SECURITY.md](SECURITY.md).
- Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- Need help? See [SUPPORT.md](SUPPORT.md). How the project is run: [GOVERNANCE.md](GOVERNANCE.md) and the maintainer handbook, [MAINTAINING.md](MAINTAINING.md).

Run `npm run verify` before opening a pull request; CI runs the same checks. Notable changes are listed in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 kavin6063
