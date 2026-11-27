import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { allocatePortSync, allocatePortWithEnv } from "./playwright.ports";

const databasePath = join(tmpdir(), `fsrs-auth-e2e-${Date.now()}.sqlite`);
const databaseUrl = `sqlite+pysqlite:///${databasePath.replace(/\\/g, "/")}`;

// Allocated by binding port 0: the launcher may pass E2E_API_PORT /
// E2E_WEB_PORT, otherwise the config allocates its own. No legacy fixed port
// is used, so concurrent stacks and stale dev servers cannot collide.
const apiPort = allocatePortWithEnv("E2E_API_PORT");
let webPort = allocatePortWithEnv("E2E_WEB_PORT");
while (webPort === apiPort) {
  webPort = allocatePortSync();
}
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const webOrigin = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: "./e2e-auth",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: webOrigin,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `cd ../api && uv run alembic upgrade head && uv run uvicorn fsrs_cards_api.main:app --host 127.0.0.1 --port ${apiPort}`,
      url: `${apiOrigin}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        DATABASE_URL: databaseUrl,
        AUTH_MODE: "bearer",
        REGISTRATION_ENABLED: "1",
        APP_ENV: "test",
        PASSWORD_MIN_LENGTH: "12",
        AUTH_TOKEN_TTL_HOURS: "720",
        STORAGE_KEY_SECRET: "e2e-storage-key-secret-0123456789abcdef",
      },
    },
    {
      command: `pnpm exec vite --port ${webPort} --strictPort`,
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        WORKBENCH_PORT: String(webPort),
        WORKBENCH_API_TARGET: apiOrigin,
      },
    },
  ],
});
