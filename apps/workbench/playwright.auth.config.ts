import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const databasePath = join(tmpdir(), `fsrs-auth-e2e-${Date.now()}.sqlite`);
const databaseUrl = `sqlite+pysqlite:///${databasePath.replace(/\\/g, "/")}`;

export default defineConfig({
  testDir: "./e2e-auth",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5174",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command:
        "cd ../api && uv run alembic upgrade head && uv run uvicorn fsrs_cards_api.main:app --port 8000",
      url: "http://127.0.0.1:8000/health",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        DATABASE_URL: databaseUrl,
        AUTH_MODE: "bearer",
        REGISTRATION_ENABLED: "1",
        APP_ENV: "test",
        PASSWORD_MIN_LENGTH: "12",
        AUTH_TOKEN_TTL_HOURS: "720",
      },
    },
    {
      command: "pnpm exec vite --port 5174 --strictPort",
      url: "http://127.0.0.1:5174",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
