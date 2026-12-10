import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Config } from "@shared/config";

/** Keeps the macOS login item in step with the `launch_at_login` setting (the shell ignores it in `tauri dev`). */
export function useLaunchAtLogin(cfg: Config | null): void {
  const value = cfg?.launch_at_login;
  useEffect(() => {
    if (value === undefined) return;
    invoke("set_launch_at_login", { on: value !== "no" }).catch((e) => console.warn("launch at login failed", e));
  }, [value]);
}
