use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    let target = env::var("TARGET").unwrap_or_default();
    // lib.rs uses this to find the sidecar next to the dev binary
    println!("cargo:rustc-env=BUDDY_TARGET={target}");
    if target.contains("apple-darwin") {
        build_speech_helper(&target);
        embed_app_plist();
    }
    tauri_build::build()
}

/// Compiles speech/SpeechHelper.swift into binaries/speech-helper-<triple>, the `externalBin` sidecar
/// that tauri-build copies next to the app binary. Needs `swiftc` (Xcode Command Line Tools).
fn build_speech_helper(target: &str) {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let src = root.join("speech/SpeechHelper.swift");
    let plist = root.join("speech/Info.plist");
    println!("cargo:rerun-if-changed=speech/SpeechHelper.swift");
    println!("cargo:rerun-if-changed=speech/Info.plist");
    let out_dir = root.join("binaries");
    fs::create_dir_all(&out_dir).expect("create src-tauri/binaries");
    let out = out_dir.join(format!("speech-helper-{target}"));
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let status = Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos12.0")])
        .args(["-framework", "Speech", "-framework", "AVFoundation"])
        // embed the Info.plist (bundle id + usage descriptions) so macOS can prompt for the helper's permissions
        .args(["-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker"])
        .arg(&plist)
        .arg("-o")
        .arg(&out)
        .arg(&src)
        .status();
    match status {
        Ok(s) if s.success() => {}
        Ok(s) => panic!("swiftc failed ({s}) building the speech helper; see errors above"),
        Err(e) => panic!("couldn't run swiftc ({e}); install the Xcode Command Line Tools (xcode-select --install)"),
    }
}

/// Embeds Info.plist (microphone / speech usage strings) into the app binary itself. macOS attributes the
/// helper's permission requests to the app that launched it; an unbundled dev binary without these strings
/// gets the helper killed on its first microphone access. A packaged .app already carries the plist.
fn embed_app_plist() {
    let plist = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("Info.plist");
    println!("cargo:rerun-if-changed=Info.plist");
    println!("cargo:rustc-link-arg-bins=-Wl,-sectcreate,__TEXT,__info_plist,{}", plist.display());
}
