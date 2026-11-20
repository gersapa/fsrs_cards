import type {
  BackendInfo,
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
  RestoreOptions,
  RestoreOutcome,
  SaveTextFileResult,
} from "./types";
import { pickArchiveSetFiles } from "./saveStream";

const POLL_INTERVAL_MS = 75;
const STARTUP_TIMEOUT_MS = 900_000;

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
  canManageBackupFiles: true,
  canManageProfiles: true,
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
  async restoreBackup(
    path: string,
    options: RestoreOptions,
  ): Promise<RestoreOutcome> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<RestoreOutcome>("restore_backup", {
      path,
      expectMedia: options.expectMedia,
      isFolder: options.isFolder,
      expectedLibraryId: options.expectedLibraryId ?? null,
    });
  },
  async chooseBackupFolder(): Promise<string | null> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("choose_backup_folder");
  },
  async chooseBackupFile(): Promise<string | null> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("choose_backup_file");
  },
  async saveTextFile(
    suggestedName: string,
    text: string,
    options: {
      mime: string;
      description: string;
      extension: string;
    },
  ): Promise<SaveTextFileResult> {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<string | null>("save_text_file", {
      suggestedName,
      contents: text,
      filterName: options.description,
      extension: options.extension,
    });
    if (path === null) {
      return { saved: false, fileName: suggestedName };
    }
    return {
      saved: true,
      fileName: path.split(/[\\/]/).pop() || suggestedName,
      path,
    };
  },
  async saveBinaryResponse(response, suggestedName, options, onProgress) {
    const buffer = await response.arrayBuffer();
    onProgress?.(buffer.byteLength);
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<string | null>("save_binary_file", {
      suggestedName,
      contents: Array.from(new Uint8Array(buffer)),
      filterName: options.description,
      extension: options.extension,
    });
    if (path === null) {
      return {
        saved: false,
        fileName: suggestedName,
        usedPicker: true,
      };
    }
    return {
      saved: true,
      fileName: path.split(/[\\/]/).pop() || suggestedName,
      path,
      usedPicker: true,
    };
  },
  async resolveArchiveSet(parent, expectedNames) {
    const parts = await pickArchiveSetFiles(expectedNames);
    if (parts === null) {
      return null;
    }
    return { parent, parts };
  },
  async listProfiles(): Promise<ProfilesList> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ProfilesList>("profiles_list");
  },
  async createProfile(name: string): Promise<ProfileSummary> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ProfileSummary>("profile_create", { name });
  },
  async switchProfile(profileId: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("profile_switch", { profileId });
  },
  async showProfilePicker(): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("profile_show_picker");
  },
  async syncProfileIdentity(
    profileId: string,
    name: string,
    passwordProtected: boolean,
  ): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("profile_sync_identity", {
      profileId,
      name,
      passwordProtected,
    });
  },
  async deleteProfile(
    profileId: string,
    token: string | null,
  ): Promise<string | null> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("profile_delete", { profileId, token });
  },
  async eraseProfile(profileId: string, confirmName: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("profile_erase", { profileId, confirmName });
  },
  async renameInactiveProfile(
    profileId: string,
    name: string,
  ): Promise<ProfileSummary> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ProfileSummary>("profile_rename_inactive", {
      profileId,
      name,
    });
  },
  async forgetProfile(profileId: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("profile_forget", { profileId });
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
