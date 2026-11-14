import { defineConfig, devices } from "@playwright/test";

const webPort = process.env.E2E_SPIKE_WEB_PORT ?? "5182";
// Workers inherit this and use the same origin for their per-worker CORS.
process.env.E2E_SPIKE_WEB_PORT = webPort;

export default defineConfig({
  testDir: "./e2e-spike",
  fullyParallel: true,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 2,
  timeout: 60_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec vite --port ${webPort} --strictPort`,
    url: `http://127.0.0.1:${webPort}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      WORKBENCH_PORT: webPort,
    },
  },
});
