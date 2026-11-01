import type { BackendInfo, PlatformAdapter, RestoreOutcome } from "./types";

const POLL_INTERVAL_MS = 250;
const STARTUP_TIMEOUT_MS = 120_000;

function startupTimeout(): BackendInfo {
  return {
    status: "error",
    baseUrl: "",
    error: "The local backend did not start in time.",
  };
}

export const tauriPlatform: PlatformAdapter = {
  canLogin: false,
  canRestoreBackups: true,
  async resolveBackend(): Promise<BackendInfo> {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const deadline = Date.now() + STARTUP_TIMEOUT_MS;
      for (;;) {
        const info = await invoke<BackendInfo>("backend_info");
        if (info.status !== "starting") {
          return info;
        }
        if (Date.now() >= deadline) {
          return startupTimeout();
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    } catch (error) {
      return { status: "error", baseUrl: "", error: String(error) };
    }
  },
  async restartBackend(): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("backend_restart");
  },
  async restoreBackup(name: string): Promise<RestoreOutcome> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<RestoreOutcome>("restore_backup", { name });
  },
  getSessionToken(): string | null {
    return null;
  },
  setSessionToken(_token: string | null): void {
    // The desktop uses the per-launch backend token, never a stored session.
  },
  async revealPath(path: string): Promise<void> {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  },
  async openExternal(url: string): Promise<void> {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  async notify(message: string): Promise<void> {
    const { isPermissionGranted, requestPermission, sendNotification } = await import(
      "@tauri-apps/plugin-notification"
    );
    let granted = await isPermissionGranted();
    if (!granted) {
      granted = (await requestPermission()) === "granted";
    }
    if (granted) {
      sendNotification({ title: "FSRS Cards", body: message });
    }
  },
};
