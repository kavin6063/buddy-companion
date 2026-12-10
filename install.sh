#!/usr/bin/env bash
# Sets up, runs, builds and installs Buddy on macOS. Run ./install.sh --help for the commands.
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./install.sh [setup|dev|build|install|check] [--yes] [--no-models] [-h|--help]

Commands:
  setup      (default) check the prerequisites, install the npm and Python dependencies,
             start Ollama if needed and pull the default models
  dev        make sure the dependencies are there, then run the app in development (npm run tauri dev)
  build      build the release app and its .dmg (npm run app:build) and print where they landed
  install    build and install /Applications/Buddy.app (npm run app:install)
  check      only report which prerequisites are present (changes nothing)

Options:
  --yes        install missing tools for you: Homebrew for node, uv and ollama, rustup's installer for Rust
               (without it the script never installs system tools; it prints the command to run)
  --no-models  skip starting Ollama and pulling the models
  -h, --help   show this help
EOF
}

# ---------- output ----------

if [ -t 1 ]; then
  BOLD=$'\033[1m'; DIM=$'\033[2m'; RED=$'\033[31m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; BLUE=$'\033[34m'; RESET=$'\033[0m'
else
  BOLD=''; DIM=''; RED=''; GREEN=''; YELLOW=''; BLUE=''; RESET=''
fi

step() { printf '\n%s==>%s %s%s%s\n' "$BLUE" "$RESET" "$BOLD" "$*" "$RESET"; }
ok() { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$*"; }
missing() { printf '  %s✗%s %s\n' "$RED" "$RESET" "$*"; }
hint() { printf '      %s%s%s\n' "$DIM" "$*" "$RESET"; }
die() { printf '\n%serror:%s %s\n' "$RED" "$RESET" "$*" >&2; exit 1; }

# ---------- arguments ----------

COMMAND="setup"
YES=0
MODELS=1
for arg in "$@"; do
  case "$arg" in
    setup | dev | build | install | check) COMMAND="$arg" ;;
    --yes | -y) YES=1 ;;
    --no-models) MODELS=0 ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown argument: $arg" ;;
  esac
done

[ "$(uname -s)" = "Darwin" ] || die "Buddy runs on macOS only (this is $(uname -s))."

cd "$(dirname "${BASH_SOURCE[0]}")"

# rustup installs into ~/.cargo/bin, which a fresh shell may not have on PATH yet.
if [ -d "$HOME/.cargo/bin" ]; then
  case ":$PATH:" in
    *":$HOME/.cargo/bin:"*) ;;
    *) export PATH="$HOME/.cargo/bin:$PATH" ;;
  esac
fi

OLLAMA_URL="http://127.0.0.1:11434"
NODE_MIN=20
RUSTUP_CMD="curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y"

have() { command -v "$1" >/dev/null 2>&1; }

# ---------- prerequisites ----------

# Installs a Homebrew formula when --yes was given and brew exists. Returns non-zero if it didn't.
brew_install() {
  local formula="$1"
  [ "$YES" = 1 ] || return 1
  if ! have brew; then
    warn "Homebrew not found, so $formula can't be installed for you (https://brew.sh)"
    return 1
  fi
  printf '      installing %s with Homebrew...\n' "$formula"
  brew install "$formula"
}

check_xcode() {
  local path
  if path="$(xcode-select -p 2>/dev/null)"; then
    ok "Xcode Command Line Tools ($path)"
    return 0
  fi
  missing "Xcode Command Line Tools"
  hint "install: xcode-select --install   (opens a macOS dialog; run the script again afterwards)"
  return 1
}

check_node() {
  if have node; then
    local version major
    version="$(node --version)"
    major="${version#v}"
    major="${major%%.*}"
    if [ "$major" -ge "$NODE_MIN" ] 2>/dev/null; then
      ok "Node.js $version"
      return 0
    fi
    missing "Node.js $version (need $NODE_MIN or newer)"
    hint "upgrade: brew upgrade node   (or use nvm / the installer from https://nodejs.org)"
    return 1
  fi
  if brew_install node && have node; then
    ok "Node.js $(node --version) (installed)"
    return 0
  fi
  missing "Node.js $NODE_MIN+"
  hint "install: brew install node"
  return 1
}

check_npm() {
  if have npm; then
    ok "npm $(npm --version)"
    return 0
  fi
  missing "npm"
  hint "npm comes with Node.js: brew install node"
  return 1
}

check_rust() {
  if ! have cargo && [ "$YES" = 1 ]; then
    printf '      installing Rust with rustup...\n'
    if curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y; then
      export PATH="$HOME/.cargo/bin:$PATH"
    fi
  fi
  if have cargo && have rustc; then
    ok "Rust $(rustc --version | awk '{print $2}') (cargo $(cargo --version | awk '{print $2}'))"
    return 0
  fi
  missing "Rust (cargo and rustc)"
  hint "install: $RUSTUP_CMD"
  return 1
}

check_uv() {
  if have uv || { brew_install uv && have uv; }; then
    ok "uv $(uv --version | awk '{print $2}')"
    return 0
  fi
  missing "uv (installs the Python backend and its Python 3.12)"
  hint "install: brew install uv"
  return 1
}

check_ollama() {
  if have ollama || { brew_install ollama && have ollama; }; then
    ok "Ollama $(ollama --version 2>/dev/null | awk '{print $NF}' | tail -n 1)"
    return 0
  fi
  missing "Ollama (runs the chat model on this Mac)"
  hint "install: brew install ollama   (or the app from https://ollama.com/download)"
  return 1
}

# Prints a line per prerequisite. Returns non-zero if any of them is missing.
check_prerequisites() {
  step "Checking prerequisites"
  local failed=0
  check_xcode || failed=1
  check_node || failed=1
  check_npm || failed=1
  check_rust || failed=1
  check_uv || failed=1
  check_ollama || failed=1
  return "$failed"
}

require_prerequisites() {
  if ! check_prerequisites; then
    if [ "$YES" = 1 ]; then
      die "some prerequisites are still missing; install them with the hints above and run this again."
    fi
    die "some prerequisites are missing; install them with the hints above (or run with --yes) and run this again."
  fi
}

# ---------- dependencies ----------

install_deps() {
  step "Installing npm packages"
  npm ci
  step "Installing the Python backend (uv sync)"
  uv sync --directory python
}

deps_present() {
  [ -d node_modules ] && [ -d python/.venv ]
}

# ---------- Ollama ----------

ollama_up() { curl -fsS --max-time 2 "$OLLAMA_URL/api/tags" >/dev/null 2>&1; }

# The models the app expects, read from the settings defaults (the one place that defines them).
default_setting() {
  local key="$1" fallback="$2" value
  value="$(node -p "require('./python/buddy/domain/config/defaults.json')['$key'] || ''" 2>/dev/null || true)"
  printf '%s' "${value:-$fallback}"
}

model_present() {
  local model="$1"
  ollama list 2>/dev/null | awk 'NR > 1 {print $1}' | grep -qx -e "$model" -e "$model:latest"
}

ensure_ollama() {
  step "Starting Ollama"
  if ollama_up; then
    ok "Ollama is serving at $OLLAMA_URL"
    return 0
  fi
  local log="${TMPDIR:-/tmp}/buddy-ollama-serve.log"
  nohup ollama serve >"$log" 2>&1 &
  local waited=0
  until ollama_up; do
    if [ "$waited" -ge 30 ]; then
      die "Ollama didn't answer at $OLLAMA_URL within 30 s (log: $log). Start it yourself (open the Ollama app, or: brew services start ollama) and run this again."
    fi
    sleep 1
    waited=$((waited + 1))
  done
  ok "started 'ollama serve' in the background (log: $log)"
}

pull_models() {
  ensure_ollama
  step "Pulling the models"
  local model
  for model in "$(default_setting chat_model qwen3:4b-instruct)" "$(default_setting embed_model nomic-embed-text)"; do
    if model_present "$model"; then
      ok "$model is already downloaded"
    else
      printf '  pulling %s (this can take a while)...\n' "$model"
      ollama pull "$model"
      ok "$model"
    fi
  done
}

# ---------- commands ----------

cmd_check() {
  YES=0 # check never installs anything
  local failed=0
  check_prerequisites || failed=1
  step "Project"
  if [ -d node_modules ]; then ok "npm packages installed"; else warn "npm packages not installed (./install.sh setup)"; fi
  if [ -d python/.venv ]; then ok "Python backend installed"; else warn "Python backend not installed (./install.sh setup)"; fi
  if have ollama; then
    if ollama_up; then
      ok "Ollama is serving at $OLLAMA_URL"
      local model
      for model in "$(default_setting chat_model qwen3:4b-instruct)" "$(default_setting embed_model nomic-embed-text)"; do
        if model_present "$model"; then ok "model $model"; else warn "model $model not downloaded (ollama pull $model)"; fi
      done
    else
      warn "Ollama is not running (open the Ollama app, or: brew services start ollama)"
    fi
  fi
  if [ "$failed" = 1 ]; then
    printf '\n%sSome prerequisites are missing.%s Install them with the hints above, or run ./install.sh setup --yes.\n' "$YELLOW" "$RESET"
    return 1
  fi
  printf '\n%sAll prerequisites are present.%s\n' "$GREEN" "$RESET"
}

cmd_setup() {
  require_prerequisites
  install_deps
  if [ "$MODELS" = 1 ]; then pull_models; else warn "skipped Ollama and the models (--no-models)"; fi
  printf '\n%sBuddy is set up.%s Next:\n' "$GREEN" "$RESET"
  printf '  ./install.sh dev       run it in development (data in ~/.buddy-dev)\n'
  printf '  ./install.sh install   build and install /Applications/Buddy.app (data in ~/.buddy)\n'
}

cmd_dev() {
  require_prerequisites
  if deps_present; then ok "dependencies installed"; else install_deps; fi
  if [ "$MODELS" = 1 ]; then ensure_ollama; fi
  if lsof -ti tcp:1420 >/dev/null 2>&1; then
    die "port 1420 is in use (another 'npm run tauri dev' or vite?). Stop it, or find it with: lsof -i tcp:1420"
  fi
  step "Starting Buddy Dev (npm run tauri dev)"
  npm run tauri dev
}

cmd_build() {
  require_prerequisites
  if ! deps_present; then install_deps; fi
  step "Building the release app (npm run app:build)"
  npm run app:build
  step "Built"
  local bundle="src-tauri/target/release/bundle" found=0 path
  while IFS= read -r path; do
    ok "$PWD/$path"
    found=1
  done < <(find "$bundle" -maxdepth 2 \( -name '*.app' -o -name '*.dmg' \) 2>/dev/null | sort)
  [ "$found" = 1 ] || warn "no .app or .dmg found under $bundle"
  hint "The app isn't signed: on first launch right-click it and choose Open, or run: xattr -dr com.apple.quarantine /path/to/Buddy.app"
}

cmd_install() {
  require_prerequisites
  if ! deps_present; then install_deps; fi
  step "Building and installing /Applications/Buddy.app (npm run app:install)"
  npm run app:install
}

case "$COMMAND" in
  check) cmd_check ;;
  setup) cmd_setup ;;
  dev) cmd_dev ;;
  build) cmd_build ;;
  install) cmd_install ;;
esac
