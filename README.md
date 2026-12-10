# Buddy

Buddy is a pixel-art desktop companion for macOS. A small character hangs from a web at the top of your screen, swings across it now and then, and reacts to what you do. It also keeps your tasks, reminders and alarms, tracks habits, runs small automation "recipes", and chats with you through a local language model served by [Ollama](https://ollama.com). Everything runs on your Mac: there is no Buddy server and no account, and your data stays in a local SQLite database.

Built with Tauri 2, React 19 and TypeScript, plus a Python (FastAPI + SQLite) backend that runs next to the app.

## Features

- **The buddy**: a transparent, always-on-top overlay character that hangs, swings across the screen, naps when you're idle and opens a laptop when a coding app is in front. Clicks pass through everywhere except the buddy itself. Two built-in suits (classic and noir) theme both the character and the app, or bring your own custom avatar.
- **Tasks, reminders and alarms** in one model: one-off or repeating, interval reminders within active hours, snooze, and alerts the buddy acts out while holding the task's emoji or a hand-drawn prop.
- **Chat with a local LLM** (default `qwen3:4b-instruct`): it creates and edits tasks, logs habits and answers questions, asks when something is unclear, and remembers facts you tell it (embeddings with `nomic-embed-text`). Voice input uses Apple's on-device speech recognition, and replies can be read aloud.
- **Nudges and Do Not Disturb**: every unprompted line goes through one gatekeeper with priorities, quiet hours, a full-screen check and daily caps. Type `shh`, `shh for 1 hour` or `/shh` to keep it quiet.
- **Morning briefing** when you sit down, and a "welcome back" after a break.
- **Senses**: battery warnings and a cheer when you plug in, headphones and music detection, local weather (umbrella, scarf, sunglasses), and an optional daily mood check-in.
- **Habits** with streaks, plus rule-based suggestions.
- **Automation recipes**: "when this happens, do that" (a time of day, a habit logged, a git push...) with conditions, and actions that create a task, show a notification, open a URL or make the buddy say something.
- **Git push cheer**: an optional global pre-push hook makes the buddy celebrate every `git push`.
- **Developer page**: a GitHub-style heatmap of time at the computer and time in coding apps, with streaks. Only seconds per day are stored, never app names.
- **Import and export** of tasks and habits as CSV or Markdown.

## Screenshots

_Screenshots coming soon._

## Requirements

- macOS 12 (Monterey) or newer
- Xcode Command Line Tools: `xcode-select --install` (the speech helper is compiled with `swiftc`)
- [Node.js](https://nodejs.org) 20 or newer, with npm
- [Rust](https://rustup.rs) stable, installed with rustup
- [uv](https://docs.astral.sh/uv/) (it also fetches the Python 3.12 the backend needs)
- [Ollama](https://ollama.com) with two models:
  - `qwen3:4b-instruct` for chat (about 2.5 GB; any model with native tool calling works, pick it in Settings)
  - `nomic-embed-text` for memory embeddings

## Quick start

```bash
git clone https://github.com/kavin6063/buddy-companion.git
cd buddy-companion
./install.sh          # check prerequisites, install dependencies, pull the models
./install.sh dev      # run Buddy in development
```

Open the dashboard from the menu bar icon or with ⌘⇧Space.

### `install.sh`

```
./install.sh [setup|dev|build|install|check] [--yes] [--no-models] [-h|--help]
```

| Command | What it does |
| --- | --- |
| `setup` (default) | Checks the prerequisites, runs `npm ci` and `uv sync --directory python`, starts `ollama serve` if Ollama isn't answering, and pulls the two models |
| `dev` | Installs the dependencies if they're missing, makes sure Ollama is up, then runs `npm run tauri dev` |
| `build` | Runs `npm run app:build` and prints the paths of the built `.app` and `.dmg` |
| `install` | Runs `npm run app:install`: builds and installs `/Applications/Buddy.app` |
| `check` | Reports each prerequisite with its version, or the command that installs it. Changes nothing |

| Option | Effect |
| --- | --- |
| `--yes` | Installs missing tools for you: `brew install` for Node.js, uv and Ollama (when Homebrew is present), and rustup's official installer for Rust. Without it the script never installs system tools; it prints the command to run and stops |
| `--no-models` | Skips starting Ollama and pulling the models |
| `-h`, `--help` | Shows the usage |

## Manual setup

The same steps by hand:

```bash
xcode-select --install                                           # once
brew install node uv ollama
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust

npm ci
uv sync --directory python

brew services start ollama          # or open the Ollama app
ollama pull qwen3:4b-instruct
ollama pull nomic-embed-text

npm run tauri dev
```

`npm run tauri dev` starts Vite on http://localhost:1420 and opens the native windows (the overlay and the dashboard) as **Buddy Dev**. The Rust shell starts the Python backend itself.

## Build and install

```bash
npm run app:build     # the Python backend as one executable (PyInstaller), then a release `tauri build`
npm run app:install   # build, back up ~/.buddy, install /Applications/Buddy.app and open it
```

`app:build` puts its output in `src-tauri/target/release/bundle/`:

- `macos/Buddy.app`
- `dmg/Buddy_<version>_<arch>.dmg`

PyInstaller builds for the machine it runs on, so an Apple silicon Mac produces an `aarch64` build and an Intel Mac an `x86_64` one. `npm run app:install -- --no-build` installs the last build again without rebuilding.

The app isn't code-signed or notarized, so macOS blocks it on first launch. Right-click `Buddy.app` and choose **Open**, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine /Applications/Buddy.app
```

## Development commands

| Command | What it does |
| --- | --- |
| `npm run tauri dev` | The full app in development (Vite on :1420, the Rust shell, the Python backend) |
| `npm run dev` | Vite only, in a browser (no overlay, tray or Tauri APIs) |
| `npm run verify` | Lint, typecheck, Vitest and the Python checks: run it before every pull request |
| `npm test` | Vitest |
| `npm run lint` | ESLint over `src` and `tests` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run py:verify` | ruff, ruff format check, mypy (strict) and pytest for the backend |
| `npm run py:dev` | Run the Python backend by hand on `~/.buddy-dev` |
| `npm run sprites` | Regenerate the character sprite sheets from `scripts/gen-sprites.mjs` |
| `npm run git-hook:install` | Install the global pre-push hook for the git push cheer (`npm run git-hook:uninstall` removes it) |
| `npm run data:backup` | Copy the production database into `~/.buddy/backups/` |
| `npm run data:dev-from-prod` | Make the development database a copy of production (quit `tauri dev` first) |
| `npm run data:restore -- <file>` | Put a backup back as the production database |

Live tests against a real Ollama (slow, not part of `verify`): `LIVE=1 uv run --directory python pytest tests/live -s`.

### Keyboard shortcuts

All of them can be changed in **Settings → Shortcuts**.

| Shortcut | Default | Works |
| --- | --- | --- |
| Open the command bar | ⌘⇧Space | anywhere |
| Speak to Buddy (press again to stop and send) | ⌘⇧M | anywhere |
| Close the chat (also cancels listening or a voice reply) | Esc | chat window |
| Microphone on / off | ⌥M | chat window |
| Voice replies on / off | ⌥V | chat window |

## Data and privacy

- The installed app keeps its data in `~/.buddy`; `npm run tauri dev` uses `~/.buddy-dev`, so development never touches your real data. `BUDDY_HOME` overrides both.
- Each folder holds the SQLite database (`buddy.db`), JSONL logs (`logs/`) and backups (`backups/`). The database is backed up before every schema migration and before `npm run app:install`.
- Chat, memory and embeddings run on your local Ollama. The backend listens on 127.0.0.1 only and needs a per-launch token.
- Nothing leaves your Mac, with one opt-in exception: weather, which asks [Open-Meteo](https://open-meteo.com) for the forecast (coordinates rounded to 2 decimals) once you turn it on and set a city.
- Voice input uses Apple's on-device speech recognition. Audio only goes to Apple if you turn on *Use Apple's servers if needed* in Settings → Voice.

## Project layout

```
src/          webview: React + TypeScript (dashboard pages, the overlay, the character)
src-tauri/    Rust shell: overlay window, tray, hotkeys, voice, starts the Python backend
python/       backend: FastAPI + SQLite (domain logic, services, migrations, tests)
assets/       character sprite sheets, icons and sounds
scripts/      sprite generators, build and install scripts, the git hook
tests/        Vitest tests for the webview and scripts
docs/         how the production and development copies are kept apart
```

## Troubleshooting

**"Can't reach Ollama" or the chat doesn't answer.** Check that Ollama is running and the models are there:

```bash
curl -s http://127.0.0.1:11434/api/version
ollama list
brew services start ollama   # or open the Ollama app
```

Then retry from Settings in the dashboard. Ollama's own log is `~/.ollama/logs/server.log`.

**Port 1420 is already in use.** Vite needs that exact port. Find and stop the old dev server with `lsof -i tcp:1420`.

**`cargo: command not found`.** rustup installs into `~/.cargo/bin`, which a fresh shell may not have on its PATH yet. Run `. "$HOME/.cargo/env"` or open a new terminal (`install.sh` adds it for you).

**The microphone or speech recognition doesn't work.** macOS asks the first time you use voice. If you declined, allow Buddy in System Settings → Privacy & Security → Microphone and → Speech Recognition (the chat offers an Open Settings button).

**Music detection asks for Automation access.** Detecting the playing app uses AppleScript. Allow Buddy in System Settings → Privacy & Security → Automation, or turn music app detection off in Settings → Audio.

**The app won't open after installing.** It's unsigned: right-click it and choose Open, or run `xattr -dr com.apple.quarantine /Applications/Buddy.app`.

**Logs.** `~/.buddy/logs/*.jsonl` (installed app) or `~/.buddy-dev/logs/*.jsonl` (development), for example `tail -f ~/.buddy/logs/chat.jsonl`.

## Contributing

Issues and pull requests are welcome. Run `npm run verify` before opening a pull request: it must pass with zero lint warnings, a clean typecheck and green tests on both the TypeScript and Python sides.

## License

[MIT](LICENSE) © 2026 kavin6063
