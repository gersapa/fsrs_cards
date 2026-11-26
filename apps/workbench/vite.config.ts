import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Both ports come from the dev launcher (`scripts/dev_launcher.py`), which
// allocates them by binding to port 0. There is deliberately no fixed API
// port: without WORKBENCH_API_TARGET the /api proxy is disabled, which is what
// the Playwright worker fixtures want (they inject a per-worker API origin).
const apiTarget = process.env.WORKBENCH_API_TARGET;
const port = Number(process.env.WORKBENCH_PORT ?? 5173);
const cacheDir = process.env.WORKBENCH_CACHE_DIR;

export default defineConfig({
  plugins: [react()],
  ...(cacheDir ? { cacheDir } : {}),
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    ...(apiTarget
      ? {
          proxy: {
            "/api": {
              target: apiTarget,
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api/, ""),
            },
          },
        }
      : {}),
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
