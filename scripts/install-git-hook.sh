#!/bin/sh
# Installs (or removes) Buddy's global pre-push hook so every `git push` makes the buddy cheer.
#   scripts/install-git-hook.sh              install
#   scripts/install-git-hook.sh --force      install even if core.hooksPath already points somewhere else
#   scripts/install-git-hook.sh --uninstall  remove
set -eu

BUDDY_HOME="${BUDDY_HOME:-$HOME/.buddy}"
dest="$BUDDY_HOME/hooks"
src="$(cd "$(dirname "$0")" && pwd)/git-hooks/pre-push"
current="$(git config --global --get core.hooksPath || true)"

case "${1:-}" in
  --uninstall)
    if [ "$current" = "$dest" ]; then git config --global --unset core.hooksPath; fi
    rm -f "$dest/pre-push"
    echo "Buddy git hook removed."
    exit 0
    ;;
  --force) ;;
  "") ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac

if [ -n "$current" ] && [ "$current" != "$dest" ] && [ "${1:-}" != "--force" ]; then
  echo "core.hooksPath is already set to: $current" >&2
  echo "Re-run with --force to replace it (its hooks will no longer run), or copy $src into that folder yourself." >&2
  exit 1
fi

mkdir -p "$dest"
cp "$src" "$dest/pre-push"
chmod +x "$dest/pre-push"
git config --global core.hooksPath "$dest"
echo "Installed $dest/pre-push and set git core.hooksPath. Pushes will now cheer in Buddy."
