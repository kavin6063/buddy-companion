"""The macOS tools the companion reads, each with a hard timeout so a stuck one can
never pile up — the same commands and limits the Rust layer used (lib.rs run_timed).
Every reader returns raw text ("" = no reading this time); parsing is domain code."""

from __future__ import annotations

import subprocess

from buddy.log import log

MUSIC_APPS = ("Spotify", "Music")


def run_timed(args: list[str], timeout_s: float) -> tuple[str, str] | None:
    """(stdout, stderr), or None when the command failed to start or took too long (it is killed)."""
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=timeout_s, check=False)
    except subprocess.TimeoutExpired:
        return None
    except OSError as e:
        log("server", level="warn", where="macos", cmd=args[0], error=str(e))
        return None
    return done.stdout, done.stderr


def power_status() -> str:
    """Raw `pmset -g batt` for the low-battery sign; gives up after 2 s."""
    r = run_timed(["pmset", "-g", "batt"], 2)
    return r[0] if r else ""


def audio_output() -> str:
    """Raw `system_profiler SPAudioDataType -json` for headphone detection; gives up after 5 s."""
    r = run_timed(["system_profiler", "SPAudioDataType", "-json"], 5)
    return r[0] if r else ""


def music_app_running(app: str) -> bool:
    """Is Spotify or Music open? Just pgrep: no Apple Events, no permission prompt, never launches the app."""
    if app not in MUSIC_APPS:
        return False
    r = run_timed(["pgrep", "-x", app], 2)
    return bool(r and r[0].strip())


def music_player_state(app: str) -> str:
    """Whether Spotify or Music is playing (never what). "off" when it isn't running (checked with pgrep first, so the
    app is never launched and no Apple Events are sent), "denied" when macOS refused Automation (-1743), "error" else."""
    if app not in MUSIC_APPS:
        return "error"
    if not music_app_running(app):
        return "off"
    script = f'if application "{app}" is running then\n\ttell application "{app}"\n\t\tset s to player state as string\n\tend tell\n\treturn s\nend if\nreturn "off"'
    r = run_timed(["osascript", "-e", script], 3)
    if r is None:
        return "error"
    out, err = r
    state = out.strip().lower()
    if state:
        return state
    return "denied" if "-1743" in err else "error"


def open_url(url: str) -> None:
    """Opens a web page in the default browser (`open`, 5 s). Raises when it didn't start; callers check the scheme."""
    r = run_timed(["open", url], 5)
    if r is None:
        raise RuntimeError(f"couldn't open {url}")
