//! Where this build keeps its data. The installed (release) app and `tauri dev` (debug) never share a folder:
//! production lives in `~/.buddy`, development in `~/.buddy-dev`. `BUDDY_HOME` overrides both, and the sidecar is
//! always started with it set, so the Python server reads and writes the same folder.

use std::path::{Path, PathBuf};

/// Shown in the menu bar so the two builds can be told apart when both run.
pub const APP_LABEL: &str = if cfg!(debug_assertions) { "Buddy Dev" } else { "Buddy" };

/// The folder name under home for a build: debug → `.buddy-dev`, release → `.buddy`.
fn folder(debug: bool) -> &'static str {
    if debug {
        ".buddy-dev"
    } else {
        ".buddy"
    }
}

/// The rule, with its inputs passed in so it can be tested.
fn resolve(env: Option<String>, home: &Path, debug: bool) -> PathBuf {
    match env {
        Some(v) if !v.trim().is_empty() => PathBuf::from(v),
        _ => home.join(folder(debug)),
    }
}

/// This build's data folder.
pub fn buddy_dir() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    resolve(std::env::var("BUDDY_HOME").ok(), &home, cfg!(debug_assertions))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_uses_buddy_and_debug_uses_buddy_dev() {
        let home = Path::new("/Users/me");
        assert_eq!(resolve(None, home, false), PathBuf::from("/Users/me/.buddy"));
        assert_eq!(resolve(None, home, true), PathBuf::from("/Users/me/.buddy-dev"));
    }

    #[test]
    fn buddy_home_wins_unless_blank() {
        let home = Path::new("/Users/me");
        assert_eq!(resolve(Some("/tmp/x".into()), home, true), PathBuf::from("/tmp/x"));
        assert_eq!(resolve(Some("  ".into()), home, false), PathBuf::from("/Users/me/.buddy"));
    }
}
