use std::{
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};

mod paths;
mod sidecar;
use paths::{buddy_dir, APP_LABEL};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

const OVERLAY: &str = "buddy";
const TRAY: &str = "main";
const DASHBOARD: &str = "dashboard";

/// Rect in overlay-local logical pixels (CSS px).
#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
pub struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Default)]
struct OverlayState {
    hit_rects: Mutex<Vec<Rect>>,
    /// When true the overlay captures all clicks (e.g. command bar open).
    force_interactive: AtomicBool,
    /// Overlay window origin in logical screen coordinates.
    origin: Mutex<(f64, f64)>,
}

#[derive(Serialize)]
struct ActiveWindow {
    app_name: String,
    title: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Serialize, Clone)]
struct CursorPayload {
    x: f64,
    y: f64,
}

#[tauri::command]
fn set_hit_rects(rects: Vec<Rect>, state: State<'_, Arc<OverlayState>>) {
    *state.hit_rects.lock().unwrap() = rects;
}

#[tauri::command]
fn set_overlay_interactive(interactive: bool, app: AppHandle, state: State<'_, Arc<OverlayState>>) {
    state.force_interactive.store(interactive, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.set_ignore_cursor_events(!interactive);
        if interactive {
            let _ = w.set_focus();
        }
    }
}

#[tauri::command]
fn focus_overlay(app: AppHandle) {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.set_focus();
    }
}

/// Overlay origin in logical screen coordinates (to convert global window bounds).
#[tauri::command]
fn get_overlay_origin(state: State<'_, Arc<OverlayState>>) -> (f64, f64) {
    *state.origin.lock().unwrap()
}

#[tauri::command]
fn get_active_window() -> Option<ActiveWindow> {
    let w = active_win_pos_rs::get_active_window().ok()?;
    if w.process_id == std::process::id() as u64 {
        return None;
    }
    Some(ActiveWindow {
        app_name: w.app_name,
        title: w.title,
        x: w.position.x,
        y: w.position.y,
        w: w.position.width,
        h: w.position.height,
    })
}

/// Seconds since last keyboard/mouse input (macOS HIDIdleTime).
#[tauri::command]
fn get_idle_seconds() -> f64 {
    let out = Command::new("ioreg").args(["-c", "IOHIDSystem", "-d", "4"]).output();
    let Ok(out) = out else { return 0.0 };
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines()
        .find(|l| l.contains("\"HIDIdleTime\""))
        .and_then(|l| l.split('=').nth(1))
        .and_then(|v| v.trim().parse::<f64>().ok())
        .map(|ns| ns / 1_000_000_000.0)
        .unwrap_or(0.0)
}

/// Runs a command with a timeout and returns (stdout, stderr); a timeout kills it and returns None.
/// Blocking: call from `spawn_blocking`.
fn run_timed(program: &str, args: &[&str], timeout: Duration) -> Option<(String, String)> {
    let mut child = Command::new(program)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let ticks = (timeout.as_millis() / 50).max(1);
    for _ in 0..ticks {
        match child.try_wait() {
            Ok(Some(_)) => {
                let out = child.wait_with_output().ok()?;
                return Some((
                    String::from_utf8_lossy(&out.stdout).into_owned(),
                    String::from_utf8_lossy(&out.stderr).into_owned(),
                ));
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(_) => break,
        }
    }
    let _ = child.kill();
    None
}

/// Raw `pmset -g batt` output for the low-battery sign (parsed in TS: backend/power/battery.ts).
/// Gives up after 2 s so a stuck pmset can't pile up; "" means "no reading this time".
#[tauri::command]
async fn get_power_status() -> String {
    tauri::async_runtime::spawn_blocking(|| run_timed("pmset", &["-g", "batt"], Duration::from_secs(2)).map(|o| o.0).unwrap_or_default())
        .await
        .unwrap_or_default()
}

/// Raw `system_profiler SPAudioDataType -json` for headphone detection (parsed in TS: backend/audio/classify.ts).
/// "" when it fails or takes more than 5 s.
#[tauri::command]
async fn get_audio_output() -> String {
    tauri::async_runtime::spawn_blocking(|| {
        run_timed("system_profiler", &["SPAudioDataType", "-json"], Duration::from_secs(5)).map(|o| o.0).unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}

/// Is Spotify or Music open? Just `pgrep`: no Apple Events, no permission prompt, never launches the app.
#[tauri::command]
async fn music_app_running(app: String) -> bool {
    if app != "Spotify" && app != "Music" {
        return false;
    }
    tauri::async_runtime::spawn_blocking(move || run_timed("pgrep", &["-x", &app], Duration::from_secs(2)).map(|o| !o.0.trim().is_empty()).unwrap_or(false))
        .await
        .unwrap_or(false)
}

/// Asks Spotify or Music whether they are playing (never what). Only the player *state* is read.
/// "off" when the app isn't running (checked with pgrep first, so the app is never launched and no Apple Events
/// are sent), "denied" when macOS refused Automation (-1743), "error" otherwise.
#[tauri::command]
async fn music_player_state(app: String) -> String {
    if app != "Spotify" && app != "Music" {
        return "error".into();
    }
    tauri::async_runtime::spawn_blocking(move || {
        let running = run_timed("pgrep", &["-x", &app], Duration::from_secs(2)).map(|o| !o.0.trim().is_empty()).unwrap_or(false);
        if !running {
            return "off".to_string();
        }
        let script = format!(
            "if application \"{app}\" is running then\n\ttell application \"{app}\"\n\t\tset s to player state as string\n\tend tell\n\treturn s\nend if\nreturn \"off\""
        );
        match run_timed("osascript", &["-e", &script], Duration::from_secs(3)) {
            Some((out, err)) => {
                let state = out.trim().to_lowercase();
                if !state.is_empty() {
                    state
                } else if err.contains("-1743") {
                    "denied".into()
                } else {
                    "error".into()
                }
            }
            None => "error".into(),
        }
    })
    .await
    .unwrap_or_else(|_| "error".into())
}

/// Launch at login (a LaunchAgent), kept in step with the `launch_at_login` setting by the overlay. Only the
/// installed app registers one: `tauri dev` never does.
#[tauri::command]
fn set_launch_at_login(on: bool, app: AppHandle) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Ok(());
    }
    use tauri_plugin_autostart::ManagerExt;
    let login = app.autolaunch();
    let enabled = login.is_enabled().map_err(|e| e.to_string())?;
    let result = if on && !enabled {
        login.enable()
    } else if !on && enabled {
        login.disable()
    } else {
        Ok(())
    };
    result.map_err(|e| e.to_string())
}

static TRAY_DND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The menu-bar title next to the tray icon: a moon while the buddy naps.
fn refresh_tray_title(app: &AppHandle) {
    let dnd = TRAY_DND.load(std::sync::atomic::Ordering::Relaxed);
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_title(if dnd { Some("☾") } else { None });
        let _ = tray.set_tooltip(Some(if dnd { format!("{APP_LABEL} (Do Not Disturb)") } else { APP_LABEL.to_string() }));
    }
}

/// Do Not Disturb badge in the menu bar.
#[tauri::command]
fn set_tray_dnd(on: bool, app: AppHandle) {
    TRAY_DND.store(on, std::sync::atomic::Ordering::Relaxed);
    refresh_tray_title(&app);
}

#[tauri::command]
fn open_dashboard(route: Option<String>, app: AppHandle) {
    show_dashboard(&app, route);
}

#[tauri::command]
fn append_log(name: String, line: String) -> Result<(), String> {
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect();
    let dir = buddy_dir().join("logs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut f = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(format!("{safe}.jsonl")))
        .map_err(|e| e.to_string())?;
    writeln!(f, "{line}").map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    fs::write(path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| e.to_string())
}

// ---------- voice input (speech-helper sidecar) ----------

const VOICE_EVENT: &str = "buddy:voice";

/// The running speech-helper, if any. One listening session at a time.
#[derive(Default)]
struct VoiceState {
    child: Mutex<Option<Child>>,
}

/// The sidecar sits next to the app binary (tauri-build copies it there, without the target triple);
/// in `tauri dev` it may still carry the triple, and as a last resort we use the build output directly.
fn speech_helper_path() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let mut candidates = vec![
        exe_dir.join("speech-helper"),
        exe_dir.join(concat!("speech-helper-", env!("BUDDY_TARGET"))),
    ];
    if cfg!(debug_assertions) {
        candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(concat!("binaries/speech-helper-", env!("BUDDY_TARGET"))));
    }
    candidates.into_iter().find(|p| p.exists())
}

fn voice_log(line: &str) {
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(buddy_dir().join("logs").join("voice.log")) {
        let _ = writeln!(f, "{} {line}", chrono_like_now());
    }
}

fn path_display(cmd: &Command) -> String {
    cmd.get_program().to_string_lossy().to_string()
}

/// Seconds since the epoch; enough to order log lines without another dependency.
fn chrono_like_now() -> String {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| format!("{:.2}", d.as_secs_f64())).unwrap_or_default()
}

/// Starts listening. The helper's JSON lines are forwarded as `buddy:voice` events to every window.
#[tauri::command]
fn voice_start(app: AppHandle, state: State<'_, Arc<VoiceState>>, pause_ms: Option<u64>, allow_server: Option<bool>) -> Result<(), String> {
    let path = speech_helper_path().ok_or("speech-helper not found; rebuild the app (it needs the Xcode Command Line Tools)")?;
    let mut slot = state.child.lock().unwrap();
    if let Some(mut old) = slot.take() {
        let _ = old.kill();
        let _ = old.wait();
    }
    let mut cmd = Command::new(path);
    cmd.arg(format!("--pause={}", pause_ms.unwrap_or(1500)));
    if allow_server.unwrap_or(false) {
        cmd.arg("--allow-server");
    }
    // what the helper prints (and its stderr) is kept in ~/.buddy/logs/voice.log for debugging
    let log_path = buddy_dir().join("logs").join("voice.log");
    let stderr = OpenOptions::new().create(true).append(true).open(&log_path).map(Stdio::from).unwrap_or_else(|_| Stdio::null());
    let mut child = cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(stderr).spawn().map_err(|e| e.to_string())?;
    voice_log(&format!("start pid={} helper={}", child.id(), path_display(&cmd)));
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let pid = child.id();
    *slot = Some(child);
    drop(slot);

    let state = state.inner().clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) {
                if v["type"] != "level" {
                    voice_log(&format!("pid={pid} {line}"));
                }
                let _ = app.emit(VOICE_EVENT, v);
            }
        }
        voice_log(&format!("pid={pid} stdout closed"));
        // reap it, unless a newer session already replaced it
        let mut slot = state.child.lock().unwrap();
        if slot.as_ref().map(|c| c.id()) == Some(pid) {
            if let Some(mut c) = slot.take() {
                let _ = c.wait();
            }
        }
        let _ = app.emit(VOICE_EVENT, serde_json::json!({ "type": "ended" }));
    });
    Ok(())
}

/// `cancel = false` finishes with what was heard so far (a `final` event follows); `true` drops it.
#[tauri::command]
fn voice_stop(state: State<'_, Arc<VoiceState>>, cancel: bool) {
    voice_log(&format!("stop cancel={cancel}"));
    let mut slot = state.child.lock().unwrap();
    let Some(child) = slot.as_mut() else { return };
    if let Some(stdin) = child.stdin.as_mut() {
        let _ = stdin.write_all(if cancel { b"cancel\n" } else { b"stop\n" });
        let _ = stdin.flush();
    }
    if cancel {
        let _ = child.kill();
    }
}

/// Opens the Privacy pane where a denied microphone / speech permission can be switched back on.
#[tauri::command]
fn open_system_settings(pane: String) -> Result<(), String> {
    let anchor = match pane.as_str() {
        "microphone" => "Privacy_Microphone",
        "speech" => "Privacy_SpeechRecognition",
        "automation" => "Privacy_Automation",
        _ => return Err("unknown pane".into()),
    };
    Command::new("open")
        .arg(format!("x-apple.systempreferences:com.apple.preference.security?{anchor}"))
        .status()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Shows the dashboard on the Space and screen the user is on right now. Closing only hides the window, so macOS
/// would otherwise switch back to the Space it was last seen on; joining all Spaces for the moment it is shown makes
/// it appear on the active one, and dropping that flag again keeps it an ordinary window afterwards.
fn show_dashboard(app: &AppHandle, route: Option<String>) {
    if let Some(w) = app.get_webview_window(DASHBOARD) {
        let hidden = !w.is_visible().unwrap_or(false);
        if hidden {
            // centre on the screen under the pointer (hidden windows have no screen of their own)
            let monitor = w
                .cursor_position()
                .ok()
                .and_then(|p| w.monitor_from_point(p.x, p.y).ok().flatten())
                .or_else(|| w.current_monitor().ok().flatten())
                .or_else(|| w.primary_monitor().ok().flatten());
            if let (Some(mon), Ok(size)) = (monitor, w.outer_size()) {
                let area = mon.work_area();
                let x = area.position.x + (area.size.width as i32 - size.width as i32).max(0) / 2;
                let y = area.position.y + (area.size.height as i32 - size.height as i32).max(0) / 2;
                let _ = w.set_position(PhysicalPosition::new(x, y));
            }
            let _ = w.set_visible_on_all_workspaces(true);
        }
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(r) = route {
            let _ = w.emit("navigate", r);
        }
        if hidden {
            let w = w.clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(200));
                let _ = w.set_visible_on_all_workspaces(false);
            });
        }
    }
}

fn point_in(rects: &[Rect], x: f64, y: f64) -> bool {
    rects
        .iter()
        .any(|r| x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
}

/// Polls the global cursor, toggles click-through on the overlay and forwards the
/// cursor position (overlay-local) so the character can react to it.
fn spawn_cursor_watcher(app: AppHandle, state: Arc<OverlayState>) {
    thread::spawn(move || {
        let mut ignoring = true;
        let mut tick: u32 = 0;
        loop {
            thread::sleep(Duration::from_millis(33));
            tick = tick.wrapping_add(1);
            let Some(win) = app.get_webview_window(OVERLAY) else { continue };
            let (gx, gy) = match mouse_position::mouse_position::Mouse::get_mouse_position() {
                mouse_position::mouse_position::Mouse::Position { x, y } => (x as f64, y as f64),
                mouse_position::mouse_position::Mouse::Error => continue,
            };
            let (ox, oy) = *state.origin.lock().unwrap();
            let (lx, ly) = (gx - ox, gy - oy);

            let inside = point_in(&state.hit_rects.lock().unwrap(), lx, ly);
            let want_ignore = !(inside || state.force_interactive.load(Ordering::SeqCst));
            if want_ignore != ignoring {
                ignoring = want_ignore;
                let _ = win.set_ignore_cursor_events(want_ignore);
            }
            if tick % 3 == 0 {
                let _ = win.emit("cursor", CursorPayload { x: lx, y: ly });
            }
        }
    });
}

fn setup_overlay(app: &AppHandle, state: &Arc<OverlayState>) -> tauri::Result<()> {
    let win = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("index.html".into()))
        .title("Buddy")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .resizable(false)
        .focused(false)
        .visible_on_all_workspaces(true)
        .build()?;

    if let Some(mon) = win.primary_monitor()?.or(win.current_monitor()?) {
        let area = mon.work_area();
        let scale = mon.scale_factor();
        win.set_position(PhysicalPosition::new(area.position.x, area.position.y))?;
        win.set_size(PhysicalSize::new(area.size.width, area.size.height))?;
        *state.origin.lock().unwrap() = (
            area.position.x as f64 / scale,
            area.position.y as f64 / scale,
        );
    }
    win.set_ignore_cursor_events(true)?;
    Ok(())
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let dash = MenuItem::with_id(app, "dashboard", "Open Dashboard", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "Hide / Show Buddy", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Buddy", true, None::<&str>)?;
    let dnd = Submenu::with_items(
        app,
        "Do Not Disturb",
        true,
        &[
            &MenuItem::with_id(app, "dnd:30", "For 30 minutes", true, None::<&str>)?,
            &MenuItem::with_id(app, "dnd:60", "For 1 hour", true, None::<&str>)?,
            &MenuItem::with_id(app, "dnd:tomorrow", "Until tomorrow", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "dnd:off", "Off", true, None::<&str>)?,
        ],
    )?;
    let briefing = MenuItem::with_id(app, "briefing", "Today's Briefing", true, None::<&str>)?;
    let music = MenuItem::with_id(app, "music:toggle", "Music Mode", true, None::<&str>)?;
    let mood = Submenu::with_items(
        app,
        "Log Mood",
        true,
        &[
            &MenuItem::with_id(app, "mood:5", "Great", true, None::<&str>)?,
            &MenuItem::with_id(app, "mood:4", "Good", true, None::<&str>)?,
            &MenuItem::with_id(app, "mood:3", "Okay", true, None::<&str>)?,
            &MenuItem::with_id(app, "mood:2", "Low", true, None::<&str>)?,
            &MenuItem::with_id(app, "mood:1", "Rough", true, None::<&str>)?,
        ],
    )?;
    let menu = Menu::with_items(app, &[&dash, &briefing, &mood, &music, &dnd, &toggle, &quit])?;
    let mut builder = TrayIconBuilder::with_id(TRAY)
        .menu(&menu)
        .tooltip(APP_LABEL)
        .on_menu_event(|app, ev| match ev.id.as_ref() {
            "dashboard" => show_dashboard(app, None),
            id if id.starts_with("dnd:") => {
                let _ = app.emit_to(OVERLAY, "buddy:dnd-request", &id[4..]);
            }
            "briefing" => {
                let _ = app.emit_to(OVERLAY, "buddy:briefing-request", ());
            }
            "music:toggle" => {
                let _ = app.emit_to(OVERLAY, "buddy:music-request", "toggle");
            }
            id if id.starts_with("mood:") => {
                let _ = app.emit_to(OVERLAY, "buddy:mood-request", &id[5..]);
            }
            "toggle" => {
                if let Some(w) = app.get_webview_window(OVERLAY) {
                    if w.is_visible().unwrap_or(true) {
                        let _ = w.hide();
                    } else {
                        let _ = w.show();
                    }
                }
            }
            "quit" => app.exit(0),
            _ => {}
        });
    // Full-colour logo (red tile, black spider); not a template image so macOS keeps the colours.
    builder = match tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png")) {
        Ok(icon) => builder.icon(icon).icon_as_template(false),
        Err(_) => match app.default_window_icon() {
            Some(icon) => builder.icon(icon.clone()),
            None => builder,
        },
    };
    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = fs::create_dir_all(buddy_dir().join("logs"));
    let state = Arc::new(OverlayState::default());

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .manage(state.clone())
        .manage(Arc::new(VoiceState::default()))
        .invoke_handler(tauri::generate_handler![
            sidecar::get_sidecar_info,
            voice_start,
            voice_stop,
            open_system_settings,
            set_hit_rects,
            set_overlay_interactive,
            focus_overlay,
            get_overlay_origin,
            get_active_window,
            get_idle_seconds,
            get_power_status,
            get_audio_output,
            music_player_state,
            music_app_running,
            set_tray_dnd,
            set_launch_at_login,
            open_dashboard,
            append_log,
            write_text_file,
            write_binary_file,
            read_text_file,
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let handle = app.handle().clone();
            setup_overlay(&handle, &state)?;
            setup_tray(&handle)?;
            let sidecar_state = sidecar::spawn_sidecar(&handle);
            app.manage(sidecar_state);
            spawn_cursor_watcher(handle, state.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the dashboard just hides it; the buddy keeps running.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == DASHBOARD {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building buddy")
        .run(|app, event| sidecar::handle_exit(app, &event));
}
