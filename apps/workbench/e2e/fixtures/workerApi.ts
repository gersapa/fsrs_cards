import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  expect,
  test as base,
  type APIRequestContext,
} from "@playwright/test";

import { endAllSessions } from "../support/sessions";
import { setBrowserEditorOpen } from "../support/settings";

const API_DIR = resolve(fileURLToPath(new URL("../../../api", import.meta.url)));
const WEB_ORIGIN = `http://127.0.0.1:${
  process.env.E2E_SPIKE_WEB_PORT ?? process.env.E2E_WEB_PORT ?? "5173"
}`;

export interface WorkerApi {
  baseURL: string;
  libraryPath: string;
}

async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function environment(libraryPath: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    APP_ENV: "test",
    CORS_ORIGINS: WEB_ORIGIN,
    DATABASE_URL: `sqlite+pysqlite:///${libraryPath.replace(/\\/g, "/")}`,
    LIBRARY_PATH: libraryPath,
  };
}

async function waitForHealth(
  baseURL: string,
  logs: () => string,
): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseURL}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // The server is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`Worker API did not become healthy at ${baseURL}\n${logs()}`);
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      child.kill();
    }
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill();
    }
  }
  await new Promise<void>((resolveExit) => {
    if (child.exitCode !== null) {
      resolveExit();
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already gone.
      }
      resolveExit();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolveExit();
    });
  });
}

export const test = base.extend<
  { api: APIRequestContext },
  { workerApi: WorkerApi }
>({
  workerApi: [
    async ({}, use, workerInfo) => {
      const port = await freePort();
      const baseURL = `http://127.0.0.1:${port}`;
      const directory = mkdtempSync(
        join(tmpdir(), `fsrs-e2e-${workerInfo.workerIndex}-`),
      );
      const libraryPath = join(directory, "library.sqlite");
      const env = environment(libraryPath);
      // Keep the API's own output after the worker exits. A failed test without
      // this log only says "ECONNREFUSED"; the server's last words explain why.
      const logFile = join(
        resolve("test-results"),
        `worker-api-${workerInfo.workerIndex}-${port}.log`,
      );
      mkdirSync(dirname(logFile), { recursive: true });
      const appendLog = (text: string) => {
        try {
          appendFileSync(logFile, text);
        } catch {
          // Diagnostics must never fail the run.
        }
      };
      appendLog(
        `[api] port=${port} library=${libraryPath} started=${new Date().toISOString()}\n`,
      );
      let child: ChildProcess | undefined;
      try {
        execFileSync("uv", ["run", "alembic", "upgrade", "head"], {
          cwd: API_DIR,
          env,
          stdio: "pipe",
        });
        child = spawn(
          "uv",
          ["run", "uvicorn", "fsrs_cards_api.main:app", "--port", String(port)],
          {
            cwd: API_DIR,
            detached: process.platform !== "win32",
            env,
            stdio: "pipe",
            windowsHide: true,
          },
        );
        let logs = "";
        child.stdout?.on("data", (chunk: Buffer) => {
          logs += chunk.toString();
          appendLog(chunk.toString());
        });
        child.stderr?.on("data", (chunk: Buffer) => {
          logs += chunk.toString();
          appendLog(chunk.toString());
        });
        child.once("exit", (code, signal) => {
          appendLog(
            `[api] exited code=${String(code)} signal=${String(signal)} at=${new Date().toISOString()}\n`,
          );
        });
        await waitForHealth(baseURL, () => logs);
        console.log(
          `[worker ${workerInfo.workerIndex}] api ${baseURL} log ${logFile}`,
        );
        await use({ baseURL, libraryPath });
      } finally {
        if (child) {
          await stopProcess(child);
        }
        try {
          rmSync(directory, {
            force: true,
            maxRetries: 20,
            recursive: true,
            retryDelay: 250,
          });
        } catch (error) {
          // Windows can keep a handle briefly after the API process exits.
          // The library is disposable; a delayed cleanup must not fail a green
          // test run.
          appendLog(
            `[worker] could not remove ${directory}: ${String(error)}\n`,
          );
        }
      }
    },
    { scope: "worker" },
  ],
  api: async ({ request }, use) => {
    await use(request);
  },
  // Existing specs use the built-in `request` fixture. Give every test a fresh
  // context against this worker's API: a context reused across long UI gaps
  // can hold a keep-alive socket uvicorn has already closed (ECONNRESET).
  request: async ({ playwright, workerApi }, use) => {
    const context = await playwright.request.newContext({
      baseURL: workerApi.baseURL,
    });
    await use(context);
    await context.dispose();
  },
  context: async ({ context, workerApi }, use) => {
    await context.addInitScript((url) => {
      const scope = globalThis as {
        __FSRS_API_BASE__?: string;
        __FSRS_SEMANTIC_INDEX_DISABLED__?: boolean;
      };
      scope.__FSRS_API_BASE__ = url;
      // Background indexing is opt-in per spec so existing flows do not race it.
      scope.__FSRS_SEMANTIC_INDEX_DISABLED__ = true;
    }, workerApi.baseURL);
    await use(context);
  },
});

// Account-level state survives between tests in one worker. Reset the two
// settings that change what the UI exposes, so no test depends on file order.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
  await endAllSessions(request);
});

export { expect };
