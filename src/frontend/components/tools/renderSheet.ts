// Draws a full sprite sheet from one character cut-out, following imageSheet's frame plan.
// Each frame is drawn at RENDER.k× (pose + overlays), halved down to 64px with smoothing, and its alpha snapped
// to on/off so the silhouette stays crisp on the desktop while the picture inside stays smooth.
import { imageSheet, SPRITE_SPEC } from "../../services/api";
import { makeCanvas } from "../../services/imageFile";

type Overlay = imageSheet.Overlay;
type Pt = imageSheet.Pt;

const INK = "rgb(18,18,24)";
const WEB = "rgb(236,238,246)";
const WHITE = "rgb(250,250,252)";
const YELLOW = "rgb(255,210,80)";
const ALPHA_ON = 128;

function drawMark(ctx: CanvasRenderingContext2D, { ch, x, y }: imageSheet.Mark, k: number) {
  ctx.lineWidth = k;
  ctx.strokeStyle = INK;
  if (ch === "*") {
    const [cx, cy, r] = [(x + 2.5) * k, (y + 2.5) * k, 3 * k];
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? r * 0.38 : r;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
    }
    ctx.closePath();
    ctx.fillStyle = YELLOW;
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (ch === "dot") {
    ctx.beginPath();
    ctx.arc((x + 1.2) * k, (y + 1.2) * k, 1.2 * k, 0, Math.PI * 2);
    ctx.fillStyle = WHITE;
    ctx.fill();
    ctx.stroke();
    return;
  }
  const size = ch === "z" ? 8 : 11;
  ctx.font = `bold ${size * k}px Arial, Helvetica, sans-serif`;
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.4 * k;
  ctx.strokeText(ch, x * k, y * k);
  ctx.fillStyle = WHITE;
  ctx.fillText(ch, x * k, y * k);
}

/** A laptop lid (seen from behind) gripped by two red gloves; `upside` when the figure hangs head down. */
function drawLaptop(ctx: CanvasRenderingContext2D, [cx, cy]: Pt, upside: boolean, typing: -1 | 0 | 1, k: number) {
  const [w, h] = [24 * k, 12 * k];
  const shift = (upside ? -2 : 2) * k;
  const [x0, y0] = [cx - w / 2, cy - h / 2 + shift];
  ctx.lineWidth = k;
  ctx.strokeStyle = INK;
  ctx.fillStyle = "rgb(118,124,150)";
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 1.5 * k);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgb(78,82,104)";
  ctx.fillRect(x0 + k, upside ? y0 + k : y0 + h - 2.5 * k, w - 2 * k, 1.5 * k);
  ctx.fillStyle = "rgb(170,225,255)";
  ctx.beginPath();
  ctx.arc(cx, y0 + h / 2, 1.6 * k, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1] as const) {
    const lift = typing === side ? k : 0;
    const hx = side < 0 ? x0 + 1.5 * k : x0 + w - 1.5 * k;
    const hy = upside ? y0 + 1.5 * k + lift : y0 + h - 1.5 * k - lift;
    ctx.beginPath();
    ctx.arc(hx, hy, 2.6 * k, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(214,36,46)";
    ctx.fill();
    ctx.stroke();
  }
}

function drawOverlay(ctx: CanvasRenderingContext2D, o: Overlay, k: number) {
  if (o.kind === "line") {
    ctx.strokeStyle = WEB;
    ctx.lineWidth = o.width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(...o.from);
    ctx.lineTo(...o.to);
    ctx.stroke();
  } else if (o.kind === "mark") drawMark(ctx, o.mark, k);
  else drawLaptop(ctx, o.center, o.upside, o.typing, k);
}

const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Renders every row of the plan into one sheet (columns × rows of RENDER.frame px) and returns it as a PNG data URL.
 * `source` should already be trimmed to a sensible size (see useSpriteMaker); `lm` are its landmarks.
 */
export async function renderSheet(source: HTMLCanvasElement, lm: imageSheet.Landmarks, onProgress?: (pct: number) => void): Promise<string> {
  const { frame: S, k } = imageSheet.RENDER;
  const plan = imageSheet.SHEET_PLAN;
  const sheet = makeCanvas(SPRITE_SPEC.columns * S, plan.length * S);
  // big → halves → frame: repeated halving keeps the downscale smooth
  const steps = [S * k];
  while (steps[steps.length - 1] > S) steps.push(steps[steps.length - 1] / 2);
  const stages = steps.map((size) => makeCanvas(size, size));
  for (const { ctx } of stages) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  for (let row = 0; row < plan.length; row++) {
    plan[row].frames.forEach((spec, col) => {
      const { pose, overlays } = imageSheet.frameScene(spec, lm);
      const big = stages[0].ctx;
      big.setTransform(1, 0, 0, 1, 0, 0);
      big.clearRect(0, 0, S * k, S * k);
      big.setTransform(...pose.matrix);
      big.drawImage(source, 0, 0);
      big.setTransform(1, 0, 0, 1, 0, 0);
      for (const o of overlays) drawOverlay(big, o, k);
      for (let i = 1; i < stages.length; i++) {
        const { canvas, ctx } = stages[i];
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(stages[i - 1].canvas, 0, 0, canvas.width, canvas.height);
      }
      const small = stages[stages.length - 1].ctx;
      const id = small.getImageData(0, 0, S, S);
      for (let i = 3; i < id.data.length; i += 4) id.data[i] = id.data[i] >= ALPHA_ON ? 255 : 0;
      sheet.ctx.putImageData(id, col * S, row * S);
    });
    onProgress?.(Math.round(((row + 1) / plan.length) * 100));
    await nextTick();
  }
  return sheet.canvas.toDataURL("image/png");
}
