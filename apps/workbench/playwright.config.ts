import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// E2E always runs against a temporary library. Never point these tests at the
// developer library in apps/api/data: a running dev API would otherwise be
// reused and the tests would create decks, notes, sessions, and plans in it.
const e2eDir = mkdtempSync(join(tmpdir(), "fsrs-e2e-"));
const e2eLibrary = join(e2eDir, "library.sqlite");
const e2eDatabaseUrl = `sqlite+pysqlite:///${e2eLibrary.replace(/\\/g, "/")}`;
// Alternate ports let the suite run beside a developer's live servers.
const apiPort = process.env.E2E_API_PORT ?? "8000";
const webPort = process.env.E2E_WEB_PORT ?? "5173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  // One local profile backs the library, so specs must not race on sessions,
  // decks, or the one-active-session rule.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `cd ../api && uv run alembic upgrade head && uv run uvicorn fsrs_cards_api.main:app --port ${apiPort}`,
      url: `http://127.0.0.1:${apiPort}/health`,
      // Refuse to reuse a dev server: its library is not the disposable E2E one.
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        DATABASE_URL: e2eDatabaseUrl,
        LIBRARY_PATH: e2eLibrary,
        APP_ENV: "test",
      },
    },
    {
      command: `pnpm exec vite --port ${webPort} --strictPort`,
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        WORKBENCH_PORT: webPort,
        WORKBENCH_API_TARGET: `http://127.0.0.1:${apiPort}`,
      },
    },
  ],
});
