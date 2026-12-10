// Reading picked image files in the webview: File → data URL → decoded image → RGBA pixels.

export function readDataUrl(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("Could not read that file."));
    r.readAsDataURL(f);
  });
}

export function decodeImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that file as an image."));
    img.src = src;
  });
}

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D is not available.");
  return { canvas, ctx };
}

/** RGBA pixels of an image or canvas at its own size. */
export function imagePixels(src: HTMLImageElement | HTMLCanvasElement): ImageData {
  const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const { ctx } = makeCanvas(w, h);
  ctx.drawImage(src, 0, 0);
  return ctx.getImageData(0, 0, w, h);
}

/** Raw bytes of a base64 data URL (e.g. a canvas PNG), for writing to disk. */
export function dataUrlBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
