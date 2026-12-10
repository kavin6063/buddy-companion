#!/bin/sh
# Builds the Python backend into one executable and puts it where Tauri's `externalBin` expects it:
# src-tauri/binaries/buddy-server-<target triple>. Used by `npm run app:build`; needs uv (and its Python 3.12).
# PyInstaller builds for the machine it runs on, so each architecture is built on its own runner.
set -eu
cd "$(dirname "$0")/.."

HOST="$(rustc -vV | sed -n 's/^host: //p')"
TARGET="${1:-$HOST}"
if [ "$TARGET" != "$HOST" ]; then
  echo "build-sidecar: PyInstaller can't cross-compile ($TARGET requested on $HOST); run this on a $TARGET machine" >&2
  exit 1
fi

uv run --directory python pyinstaller --noconfirm --clean --workpath build --distpath dist buddy-server.spec
mkdir -p src-tauri/binaries
cp python/dist/buddy-server "src-tauri/binaries/buddy-server-$TARGET"
echo "built src-tauri/binaries/buddy-server-$TARGET"
