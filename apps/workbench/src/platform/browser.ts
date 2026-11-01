import type { PlatformAdapter } from "./types";

export const browserPlatform: PlatformAdapter = {
  async openExternal(url: string): Promise<void> {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  async notify(message: string): Promise<void> {
    console.info(`[FSRS Cards] ${message}`);
  },
};
