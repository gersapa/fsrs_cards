import { browserStorage, loadSessionToken, saveSessionToken } from "./session";
import type { BackendInfo, PlatformAdapter, RestoreOutcome } from "./types";

export interface BrowserEnv {
  VITE_API_BASE_URL?: string;
  VITE_API_TOKEN?: string;
}

export function browserBackendInfo(
  env: BrowserEnv = import.meta.env as unknown as BrowserEnv,
): BackendInfo {
  return {
    status: "ready",
    baseUrl: env.VITE_API_BASE_URL ?? "/api",
    token: env.VITE_API_TOKEN || undefined,
  };
}

export const browserPlatform: PlatformAdapter = {
  canLogin: true,
  canRestoreBackups: false,
  async resolveBackend(): Promise<BackendInfo> {
    return browserBackendInfo();
  },
  async restoreBackup(_name: string): Promise<RestoreOutcome> {
    throw new Error("Restoring backups is only available in the desktop app.");
  },
  getSessionToken(): string | null {
    return loadSessionToken(browserStorage());
  },
  setSessionToken(token: string | null): void {
    saveSessionToken(browserStorage(), token);
  },
  async restartBackend(): Promise<void> {
    // The browser has no local backend process to restart.
  },
  async revealPath(path: string): Promise<void> {
    console.info(`[FSRS Cards] ${path}`);
  },
  async openExternal(url: string): Promise<void> {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  async notify(message: string): Promise<void> {
    console.info(`[FSRS Cards] ${message}`);
  },
};
