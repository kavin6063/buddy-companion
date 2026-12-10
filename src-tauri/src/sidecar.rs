//! The Python backend's keeper: spawns `buddy-server`, keeps it alive, and hands
//! the webview its address. A packaged app runs the bundled PyInstaller binary
//! (`externalBin`, see tauri.release.conf.json); a debug build runs the repo's uv
//! project instead. Discovery goes through
//! `<data folder>/sidecar.json` (`paths.rs`: `~/.buddy`, or `~/.buddy-dev` for `tauri dev`), which the server writes
//! once it is migrated and listening:
//! `{ "port": u16, "token": String, "pid": u32 }`.

use std::{
    fs,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, RunEvent};

use crate::paths::buddy_dir;

fn handshake_path() -> PathBuf {
    buddy_dir().join("sidecar.json")
}

#[derive(Serialize, Clone)]
pub struct SidecarInfo {
    pub port: u16,
    pub token: String,
}

/// The pid the current handshake file names, if that process is alive.
fn live_handshake_pid() -> Option<i32> {
    let raw = fs::read_to_string(handshake_path()).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let pid = v["pid"].as_i64()? as i32;
    (unsafe { libc::kill(pid, 0) } == 0).then_some(pid)
}

/// The server's address and bearer token, once it has written its handshake.
#[tauri::command]
pub fn get_sidecar_info() -> Result<SidecarInfo, String> {
    let raw = fs::read_to_string(handshake_path()).map_err(|e| format!("sidecar not ready: {e}"))?;
    let v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    Ok(SidecarInfo {
        port: v["port"].as_u64().ok_or("no port")? as u16,
        token: v["token"].as_str().ok_or("no token")?.to_string(),
    })
}

/// The bundled server: tauri-build copies `externalBin` next to the app binary without the target triple
/// (with it in some dev layouts).
fn bundled_server() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    [dir.join("buddy-server"), dir.join(concat!("buddy-server-", env!("BUDDY_TARGET")))]
        .into_iter()
        .find(|p| p.is_file())
}

/// How to start the server: the bundled binary when there is one, else (debug builds only) the repo's uv
/// project (CARGO_MANIFEST_DIR = src-tauri). A release build without its binary is a packaging mistake.
fn server_command() -> std::io::Result<Command> {
    if let Some(bin) = bundled_server() {
        return Ok(Command::new(bin));
    }
    if cfg!(debug_assertions) {
        let project = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("python");
        let mut cmd = Command::new("uv");
        cmd.args(["run", "--project"]).arg(&project).args(["python", "-m", "buddy.main"]);
        return Ok(cmd);
    }
    Err(std::io::Error::new(std::io::ErrorKind::NotFound, "buddy-server is missing from the app bundle"))
}

fn spawn_once() -> std::io::Result<Child> {
    let log = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(buddy_dir().join("logs").join("sidecar.jsonl"))?;
    let err = log.try_clone()?;
    let mut cmd = server_command()?;
    // the server's data folder is this build's: production and development never share one
    cmd.env("BUDDY_HOME", buddy_dir());
    cmd.stdout(Stdio::from(log)).stderr(Stdio::from(err));
    cmd.spawn()
}

pub struct SidecarState {
    child: Mutex<Option<Child>>,
}

/// Starts the server and a watcher thread that respawns it with backoff. After five
/// failures in a row it gives up and tells the frontend (`buddy:sidecar-down`).
pub fn spawn_sidecar(app: &AppHandle) -> Arc<SidecarState> {
    let state = Arc::new(SidecarState { child: Mutex::new(None) });
    let watcher_state = state.clone();
    let handle = app.clone();
    thread::spawn(move || {
        let mut failures: u32 = 0;
        loop {
            let child = match spawn_once() {
                Ok(c) => c,
                Err(e) => {
                    eprintln!("sidecar spawn failed: {e}");
                    failures += 1;
                    if failures >= 5 {
                        let _ = handle.emit("buddy:sidecar-down", ());
                        return;
                    }
                    thread::sleep(Duration::from_secs(2u64.pow(failures).min(30)));
                    continue;
                }
            };
            let id = child.id();
            *watcher_state.child.lock().unwrap() = Some(child);
            // wait for this child; a healthy run (>60 s) resets the backoff
            let started = std::time::Instant::now();
            loop {
                thread::sleep(Duration::from_millis(500));
                let mut guard = watcher_state.child.lock().unwrap();
                match guard.as_mut() {
                    Some(c) if c.id() == id => match c.try_wait() {
                        Ok(Some(status)) => {
                            eprintln!("sidecar exited: {status}");
                            *guard = None;
                            break;
                        }
                        Ok(None) => {}
                        Err(_) => {
                            *guard = None;
                            break;
                        }
                    },
                    _ => return, // shut down on purpose
                }
            }
            // a healthy server from a previous app run (dev relaunches orphan the child):
            // adopt it instead of fighting its single-instance guard, and keep watching it
            if let Some(pid) = live_handshake_pid() {
                eprintln!("sidecar: adopting the already-running server (pid {pid})");
                while live_handshake_pid() == Some(pid) {
                    thread::sleep(Duration::from_secs(2));
                }
                eprintln!("sidecar: adopted server (pid {pid}) is gone; respawning");
                failures = 0;
                continue;
            }
            if started.elapsed() > Duration::from_secs(60) {
                failures = 0;
            } else {
                failures += 1;
            }
            if failures >= 5 {
                let _ = handle.emit("buddy:sidecar-down", ());
                return;
            }
            thread::sleep(Duration::from_secs(2u64.pow(failures.max(1)).min(30)));
        }
    });
    state
}

/// SIGTERM the server on app exit (RunEvent::Exit), so it removes its handshake file.
pub fn handle_exit(app: &AppHandle, event: &RunEvent) {
    if let RunEvent::Exit = event {
        if let Some(state) = app.try_state::<Arc<SidecarState>>() {
            let mut guard = state.child.lock().unwrap();
            if let Some(child) = guard.take() {
                unsafe {
                    libc::kill(child.id() as i32, libc::SIGTERM);
                }
            }
        }
        // an adopted server (spawned by a previous app run) is ours too
        if let Some(pid) = live_handshake_pid() {
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
        }
        thread::sleep(Duration::from_millis(300));
    }
}
