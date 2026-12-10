import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { setShellOrigin } from "./ground";

const Origin = z.tuple([z.number(), z.number()]);

/**
 * Loads the overlay's work-area origin from the Rust shell, which knows it exactly (window.screenY is unreliable in
 * the webview). Until it arrives, or if it fails, the floor falls back to the webview's own guess.
 */
export async function loadOverlayOrigin(): Promise<void> {
  try {
    setShellOrigin(Origin.parse(await invoke("get_overlay_origin")));
  } catch (e) {
    console.warn("overlay origin unavailable, using window.screenX/Y", e);
  }
}
