#!/bin/sh
# Builds Buddy and installs it as /Applications/Buddy.app: the production app, whose data lives in ~/.buddy.
# Stops the running copy first and backs up its database, so installing a new version never risks your data (the
# new version also backs up before migrating). `--no-build` installs the last build as it is.
set -eu
cd "$(dirname "$0")/.."

APP="/Applications/Buddy.app"
BUILT="src-tauri/target/release/bundle/macos/Buddy.app"

# A development server must never own the production data: older dev builds used ~/.buddy, and their shell would
# respawn the server we stop below. Quit that `tauri dev` first (current dev builds use ~/.buddy-dev).
pid=$(sed -n 's/.*"pid": *\([0-9]*\).*/\1/p' "$HOME/.buddy/sidecar.json" 2>/dev/null || true)
if [ -n "$pid" ] && ps -o command= -p "$pid" 2>/dev/null | grep -q "buddy.main"; then
  echo "install-app: a development server (pid $pid) is using the production data in ~/.buddy; quit \`tauri dev\` and run this again" >&2
  exit 1
fi

[ "${1:-}" = "--no-build" ] || npm run app:build
[ -d "$BUILT" ] || { echo "install-app: $BUILT is missing; run without --no-build" >&2; exit 1; }

sh scripts/data-copy.sh stop-prod
sh scripts/data-copy.sh backup
rm -rf "$APP"
ditto "$BUILT" "$APP"
echo "installed $APP ($(defaults read "$APP/Contents/Info.plist" CFBundleShortVersionString))"
open "$APP"
