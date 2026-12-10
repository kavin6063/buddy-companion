# Building and releasing Buddy

Two copies of Buddy live side by side and never share data:

| | Installed app (production) | `npm run tauri dev` (development) |
|---|---|---|
| Where | `/Applications/Buddy.app` | the repo |
| Data (database, logs, backups, handshake) | `~/.buddy` | `~/.buddy-dev` |
| Bundle id / name | `io.github.kavin6063.buddy` / Buddy | `io.github.kavin6063.buddy.dev` / Buddy Dev |
| Launch at login | yes (Settings → Buddy) | never |

The folder comes from one rule in `src-tauri/src/paths.rs` (release → `~/.buddy`, debug → `~/.buddy-dev`, `BUDDY_HOME` overrides), and the shell starts the Python server with `BUDDY_HOME` set, so both halves always agree. `npm run py:dev` uses `~/.buddy-dev` too. The git-push hook writes to `~/.buddy` (the installed app cheers). Both builds can run at once; in dev, a global hotkey the installed app already owns is skipped with a console warning.

## Commands

```bash
npm run app:install               # build, stop the installed app, back up ~/.buddy, install /Applications/Buddy.app, open it
npm run app:install -- --no-build # install the last build again
npm run version:set 2.0.0         # package.json, tauri.conf.json, Cargo.toml, pyproject.toml
npm run data:backup               # copy the production database into ~/.buddy/backups
npm run data:dev-from-prod        # make the dev database a copy of production (quit tauri dev first)
npm run data:restore -- <file>    # put a backup back as the production database (quits and reopens Buddy)
```

`app:install` refuses to run while an old development build is using `~/.buddy`: quit that `tauri dev` first.

## Upgrading your own installed copy

Public releases follow the checklist in [MAINTAINING.md](../MAINTAINING.md#8-releases): a release pull request, then a `vX.Y.Z` tag that the *Release* workflow turns into a draft GitHub Release. To move your own `/Applications/Buddy.app` and `~/.buddy` to a new version safely:

1. Develop on a branch with `npm run tauri dev`; it only ever touches `~/.buddy-dev`.
2. Rehearse the upgrade on real data: quit `tauri dev`, `npm run data:dev-from-prod`, start `tauri dev` again. The new migrations run on a fresh copy of production; check that everything is there.
3. `npm run verify`.
4. Once the release is merged and tagged, check out that tag (or `main`) and run `npm run app:install`. The production database is backed up, the app is replaced, and on its first start the new version migrates `~/.buddy` forward (taking another backup first, in `~/.buddy/backups/buddy-schema<N>-<time>.db`, newest 5 kept).

### Rolling back

```bash
git checkout v1.0.0
npm run app:install
npm run data:restore -- ~/.buddy/backups/<the backup from before the upgrade>.db
git checkout main
```

An older version can't read a database a newer one migrated, so restore the backup taken before the upgrade.

## Rules that keep production data safe

- Schema changes are new migration files only; never edit a migration that has shipped (a tagged version ran it).
- Every new setting gets its default in `python/buddy/domain/config/defaults.json`; production databases pick it up from there.
- Stored JSON (recipes, state blobs) is validated when read, so data written by an older version never crashes a newer one.
- The app isn't code-signed or notarized: build and install it on your own Mac. A new bundle id means macOS asks again for notifications, microphone/speech and Automation.
