#!/bin/sh
# Production and development data, kept apart: the installed app uses ~/.buddy, `tauri dev` uses ~/.buddy-dev.
#   sh scripts/data-copy.sh backup          copy the production database into ~/.buddy/backups (safe while it runs)
#   sh scripts/data-copy.sh dev-from-prod   replace the development database with a copy of production
#   sh scripts/data-copy.sh restore <file>  put a backup back as the production database (quits and reopens Buddy)
# Copies go through sqlite's online backup, so a running app never leaves a half-written copy.
set -eu

PROD="${BUDDY_PROD_HOME:-$HOME/.buddy}"
DEV="${BUDDY_DEV_HOME:-$HOME/.buddy-dev}"

# The pid named in a data folder's handshake file, if that server is running.
server_pid() {
  f="$1/sidecar.json"
  [ -f "$f" ] || return 0
  pid=$(sed -n 's/.*"pid": *\([0-9]*\).*/\1/p' "$f")
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then echo "$pid"; fi
}

stamp() { date +%Y%m%dT%H%M%S; }

backup() {
  [ -f "$PROD/buddy.db" ] || { echo "no production database at $PROD/buddy.db yet: nothing to back up"; return 0; }
  mkdir -p "$PROD/backups"
  out="$PROD/backups/buddy-manual-$(stamp).db"
  sqlite3 "$PROD/buddy.db" ".backup '$out'"
  echo "backed up production → $out"
}

dev_from_prod() {
  [ -f "$PROD/buddy.db" ] || { echo "no production database at $PROD/buddy.db" >&2; exit 1; }
  if [ -n "$(server_pid "$DEV")" ]; then
    echo "the development app is running on $DEV: quit \`tauri dev\` first, then run this again" >&2
    exit 1
  fi
  mkdir -p "$DEV"
  rm -f "$DEV/buddy.db" "$DEV/buddy.db-wal" "$DEV/buddy.db-shm"
  sqlite3 "$PROD/buddy.db" ".backup '$DEV/buddy.db'"
  echo "development database ($DEV/buddy.db) is now a copy of production"
}

# Quits the installed app and waits for the server that owns the production data to exit.
stop_prod() {
  osascript -e 'quit app id "io.github.kavin6063.buddy"' >/dev/null 2>&1 || true
  pid=$(server_pid "$PROD")
  [ -z "$pid" ] && return 0
  kill "$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 1
  done
  kill -9 "$pid" 2>/dev/null || true
}

restore() {
  src="${1:-}"
  [ -f "$src" ] || { echo "usage: data-copy.sh restore <backup .db file>" >&2; exit 1; }
  stop_prod
  backup
  rm -f "$PROD/buddy.db-wal" "$PROD/buddy.db-shm"
  cp "$src" "$PROD/buddy.db"
  echo "restored $src as the production database"
  [ -d /Applications/Buddy.app ] && open /Applications/Buddy.app
}

case "${1:-}" in
  backup) backup ;;
  dev-from-prod) dev_from_prod ;;
  restore) shift; restore "${1:-}" ;;
  stop-prod) stop_prod ;;
  *) echo "usage: data-copy.sh backup | dev-from-prod | restore <file>" >&2; exit 1 ;;
esac
