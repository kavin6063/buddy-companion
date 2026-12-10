# Security policy

## Supported versions

Security fixes go into the latest release on `main`. Please make sure you can reproduce an issue on the latest version before reporting it.

## Reporting a vulnerability

**Please don't report security issues in public issues, discussions or pull requests.**

Report them privately through GitHub's [private vulnerability reporting](https://github.com/kavin6063/buddy-companion/security/advisories/new) (the **Security → Report a vulnerability** button on the repository).

Please include:

- what the issue is and what an attacker could do with it,
- the steps or a proof of concept to reproduce it,
- the Buddy version and macOS version you tested on.

You can expect an acknowledgement within 7 days, and we aim to fix and disclose confirmed issues within 90 days of the report. Once the issue is confirmed, we'll work on a fix, agree on a disclosure date with you and credit you in the release notes (unless you'd rather stay anonymous).

## Scope

Buddy runs entirely on your Mac. Areas where a report is especially valuable:

- the local backend on `127.0.0.1` and its per-launch bearer token (`~/.buddy/sidecar.json`),
- the WebSocket and the CORS rules between the webview and the backend,
- automation recipes (for example, the `open_url` action must only open `http(s)` URLs),
- importing files (CSV/Markdown, custom avatar sprite sheets),
- the git pre-push hook and the inbox file it writes,
- anything that could send local data off the machine.

Issues in third-party dependencies (Tauri, Ollama, FastAPI...) should go to those projects, though we're glad to hear about them if they affect Buddy.
