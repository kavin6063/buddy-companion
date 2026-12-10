import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  resolve: {
    alias: {
      "@shared": r("./src/shared"),
      "@lib": r("./src/frontend/lib"),
      "@frontend": r("./src/frontend"),
      "@lines": r("./python/buddy/domain/lines"),
      "@appconfig": r("./python/buddy/domain/config"),
      "@assets": r("./assets"),
    },
  },
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  test: { environment: "node", include: process.env.LIVE ? ["tests/**/*.live.ts"] : ["tests/**/*.test.ts"] },
});
