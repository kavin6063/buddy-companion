#!/usr/bin/env bash
# Run Buddy in dev mode (Tauri + Vite). Usage: ./dev.sh [--web] [--pull]
#   --web   run only the Vite dev server (Tauri APIs won't work in a browser)
#   --pull  download any missing Ollama models instead of just warning
set -euo pipefail
cd "$(dirname "$0")"

[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

command -v node  >/dev/null || { echo "node not found"; exit 1; }
command -v cargo >/dev/null || { echo "Rust not found: https://rustup.rs"; exit 1; }

[ -d node_modules ] || npm install

WEB=0
PULL=0
for arg in "$@"; do
  case "$arg" in
    --web) WEB=1 ;;
    --pull) PULL=1 ;;
    *) echo "Unknown option: $arg"; exit 1 ;;
  esac
done

# The models the app expects, read from the one place that defines them (the settings defaults).
DEFAULTS_JSON=python/buddy/domain/config/defaults.json
setting_default() {
  node -p "require('./$DEFAULTS_JSON')['$1'] || ''"
}
CHAT_MODEL="$(setting_default chat_model)"
EMBED_MODEL="$(setting_default embed_model)"

# Ollama powers chat and memory; start it if installed and not already running.
OLLAMA_PID=""
if command -v ollama >/dev/null; then
  if ! curl -fs http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    echo "Starting ollama..."
    ollama serve >/dev/null 2>&1 &
    OLLAMA_PID=$!
    trap '[ -n "$OLLAMA_PID" ] && kill "$OLLAMA_PID" 2>/dev/null || true' EXIT
    # give it a moment to come up before we ask what's installed
    for _ in $(seq 1 20); do
      curl -fs http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break
      sleep 0.25
    done
  fi
  for m in "$CHAT_MODEL" "$EMBED_MODEL"; do
    [ -n "$m" ] || continue
    if ! ollama list 2>/dev/null | grep -q "^${m}\(:latest\)\?[[:space:]]"; then
      if [ "$PULL" = 1 ]; then
        echo "Pulling $m..."
        ollama pull "$m"
      else
        echo "Note: model missing, run: ollama pull $m   (or ./dev.sh --pull)"
      fi
    fi
  done
else
  echo "Note: ollama not installed; chat will be unavailable (brew install ollama)."
fi

# Vite uses strictPort 1420; free it if a stale dev server holds it (but not a live one from another terminal).
if lsof -ti tcp:1420 >/dev/null 2>&1; then
  echo "Port 1420 is in use; stopping the stale dev server..."
  lsof -ti tcp:1420 | xargs kill 2>/dev/null || true
  sleep 0.5
fi

if [ "$WEB" = 1 ]; then
  npm run dev
else
  # Rust changes need a restart of this script; Vite hot-reloads the TypeScript side.
  npm run tauri dev
fi
