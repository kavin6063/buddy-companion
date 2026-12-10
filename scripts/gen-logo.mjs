// Builds the brand icons from assets/icons/spidy-logo.jpg:
//   assets/icons/logo.png           1024px app icon (black spider on a red rounded tile)
//   assets/icons/logo-inverted.png  256px dashboard logo (red spider, transparent background)
//   src-tauri/icons/tray.png        88px menu-bar icon (same art as the app icon)
// The JPEG is a 24x27 pixel grid with black grid lines, so each cell's centre is sampled and the art is
// redrawn cleanly. Needs macOS `sips` to decode the JPEG.
// Usage: node scripts/gen-logo.mjs (then: npx tauri icon assets/icons/logo.png)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";  
import { PNG } from "pngjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "assets/icons/spidy-logo.jpg");
const COLS = 24,
  ROWS = 27;
const DARK_BELOW = 60; // luminance under this counts as the black spider
const RED = [181, 49, 34],
  BLACK = [17, 17, 17],
  THEME_RED = [226, 54, 54]; // theme.css --red

function decodeGrid() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "buddy-logo-"));
  const png = path.join(tmp, "src.png");
  execFileSync("sips", ["-s", "format", "png", SRC, "--out", png], { stdio: "ignore" });
  const img = PNG.sync.read(fs.readFileSync(png));
  fs.rmSync(tmp, { recursive: true });
  const cw = img.width / COLS,
    ch = img.height / ROWS;
  return Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => {
      const i = (Math.floor((r + 0.5) * ch) * img.width + Math.floor((c + 0.5) * cw)) * 4;
      return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2] < DARK_BELOW;
    }),
  );
}

// Coverage (0..1) of a rounded square, anti-aliased at the edge.
function tileAlpha(x, y, size, radius) {
  const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0);
  const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
  return Math.min(1, Math.max(0, radius - Math.hypot(dx, dy) + 0.5));
}

function render(file, size, scale, grid, { tile, bg, fg }) {
  const png = new PNG({ width: size, height: size });
  const ox = Math.floor((size - COLS * scale) / 2),
    oy = Math.floor((size - ROWS * scale) / 2);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const cx = Math.floor((x - ox) / scale),
        cy = Math.floor((y - oy) / scale);
      const spider = cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS && grid[cy][cx];
      const a = tile ? tileAlpha(x, y, size, size * 0.22) : 1;
      const rgb = spider ? fg : bg;
      const i = (y * size + x) * 4;
      png.data[i] = rgb?.[0] ?? 0;
      png.data[i + 1] = rgb?.[1] ?? 0;
      png.data[i + 2] = rgb?.[2] ?? 0;
      png.data[i + 3] = spider || bg ? Math.round(a * 255) : 0;
    }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
}

const grid = decodeGrid();
const art = { tile: true, bg: RED, fg: BLACK };
render(path.join(root, "assets/icons/logo.png"), 1024, 28, grid, art);
render(path.join(root, "src-tauri/icons/tray.png"), 88, 3, grid, art);
// Inverted: no background at all, so the sidebar's own panel colour shows through in every suit.
render(path.join(root, "assets/icons/logo-inverted.png"), 256, 8, grid, { tile: false, bg: null, fg: THEME_RED });
console.log(`wrote logo.png, logo-inverted.png and tray.png from ${path.relative(root, SRC)}`);
