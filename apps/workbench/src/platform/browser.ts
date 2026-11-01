import type { BackendInfo, PlatformAdapter } from "./types";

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
  async resolveBackend(): Promise<BackendInfo> {
    return browserBackendInfo();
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
