import { defineConfig, devices } from "@playwright/test";

import { allocatePortWithEnv } from "./playwright.ports";

// Each Playwright worker starts its own API and temporary library in
// e2e/fixtures/workerApi.ts. The browser is told that worker's API URL before
// the app loads, so specs can run in parallel without sharing a profile.
//
// The Vite port is allocated by binding port 0 (or taken from E2E_WEB_PORT), so
// a stale dev server on 5173 can never be reused by mistake.
const webPort = allocatePortWithEnv("E2E_WEB_PORT");
process.env.E2E_WEB_PORT = String(webPort);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: process.env.E2E_WORKERS
    ? Number(process.env.E2E_WORKERS)
    : process.env.CI
      ? 4
      : "50%",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      // The simulator asserts the empty-profile state. Give that spec its own
      // project so its workers start with a fresh library instead of inheriting
      // cards from earlier tests on the same worker.
      testIgnore: /revision-simulator\.spec\.ts/,
    },
    {
      name: "revision-simulator",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /revision-simulator\.spec\.ts/,
    },
  ],
  webServer: {
    command: `pnpm exec vite --port ${webPort} --strictPort`,
    url: `http://127.0.0.1:${webPort}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      WORKBENCH_PORT: String(webPort),
    },
  },
});
