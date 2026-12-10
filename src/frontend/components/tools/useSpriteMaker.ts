import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { analyzeSprite, imageSheet, type SpriteReport } from "../../services/api";
import { dataUrlBytes, decodeImage, imagePixels, makeCanvas, readDataUrl } from "../../services/imageFile";
import { setPendingSheet } from "../../services/pendingSheet";
import { setPreviewSheet } from "../character/SpriteAnimations";
import { openTabNext } from "../settings/sections";
import { renderSheet } from "./renderSheet";

/** Sources are scaled down to at most this many px on their long side before checking and rendering. */
const MAX_SIDE = 1600;

export interface SpriteSource {
  name: string;
  /** Data URL of the picked file, for the thumbnail. */
  url: string;
  canvas: HTMLCanvasElement;
  check: imageSheet.SourceCheck;
}
export interface SpriteResult {
  dataUrl: string;
  img: HTMLImageElement;
  report: SpriteReport;
}

/** The picked image on a canvas, scaled down if it is very large. */
function toCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const { canvas, ctx } = makeCanvas(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const baseName = (file: string) => file.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();

/** Image → sprite sheet flow for the Tools page: pick, check, generate, preview, download or hand to the Avatar Studio. */
export function useSpriteMaker() {
  const navigate = useNavigate();
  const [source, setSource] = useState<SpriteSource | null>(null);
  const [result, setResult] = useState<SpriteResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => () => setPreviewSheet(null), []);

  const reset = () => {
    setError("");
    setMsg("");
    setResult(null);
    setPreviewSheet(null);
  };

  const pick = async (f: File | undefined) => {
    reset();
    setSource(null);
    if (!f) return;
    const { types, maxBytes } = imageSheet.SOURCE_LIMITS;
    if (!types.some((t) => t === f.type)) return setError("Please choose a PNG or WebP image with a transparent background.");
    if (f.size > maxBytes) return setError(`That file is over ${maxBytes / 1024 / 1024} MB. Try a smaller export.`);
    try {
      const url = await readDataUrl(f);
      const canvas = toCanvas(await decodeImage(url));
      setSource({ name: baseName(f.name), url, canvas, check: imageSheet.checkSourceImage(imagePixels(canvas)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const generate = async () => {
    if (!source?.check.ok) return;
    reset();
    setProgress(0);
    try {
      const lm = imageSheet.findLandmarks(imagePixels(source.canvas));
      const dataUrl = await renderSheet(source.canvas, lm, setProgress);
      const img = await decodeImage(dataUrl);
      setPreviewSheet(dataUrl);
      setResult({ dataUrl, img, report: analyzeSprite(imagePixels(img)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  const download = async () => {
    if (!result || !source) return;
    const path = await save({ defaultPath: `${source.name || "buddy"}-sprites.png`, filters: [{ name: "PNG", extensions: ["png"] }] });
    if (!path) return;
    try {
      await invoke("write_binary_file", { path, bytes: Array.from(dataUrlBytes(result.dataUrl)) });
      setMsg(`Saved to ${path}`);
    } catch (e) {
      setError(String(e));
    }
  };

  /** Opens Settings → Look with this sheet loaded in the Avatar Studio, ready to name and save. */
  const useAsAvatar = () => {
    if (!result) return;
    setPendingSheet({ dataUrl: result.dataUrl, name: source?.name ?? "" });
    openTabNext("set-look");
    navigate("/settings");
  };

  return { source, result, progress, error, msg, pick, generate, download, useAsAvatar };
}
