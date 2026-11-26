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

/** Fixed IPC chunk size for desktop binary export (6 MiB). */
export const EXPORT_CHUNK_BYTES = 6 * 1024 * 1024;

function abortError(): Error {
  const error = new Error("Export cancelled.");
  error.name = "AbortError";
  return error;
}

function fileNameOf(path: string, fallback: string): string {
  return path.split(/[\\/]/).pop() || fallback;
}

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
  async saveBinaryResponse(response, suggestedName, options, onProgress, signal) {
    const { invoke } = await import("@tauri-apps/api/core");
    if (signal?.aborted) {
      throw abortError();
    }
    const path = await invoke<string | null>("save_binary_begin", {
      suggestedName,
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

    let written = 0;
    let append = false;
    const sendChunk = async (chunk: Uint8Array): Promise<void> => {
      if (signal?.aborted) {
        throw abortError();
      }
      // Awaited sequentially: at most one chunk is in flight at a time.
      await invoke("save_binary_chunk", {
        path,
        chunk: Array.from(chunk),
        append,
      });
      append = true;
      written += chunk.byteLength;
      onProgress?.(written);
    };

    try {
      const body = response.body;
      if (body === null) {
        const buffer = new Uint8Array(await response.arrayBuffer());
        for (let offset = 0; offset < buffer.byteLength; offset += EXPORT_CHUNK_BYTES) {
          await sendChunk(
            buffer.subarray(offset, offset + EXPORT_CHUNK_BYTES),
          );
        }
      } else {
        const reader = body.getReader();
        let buffer = new Uint8Array(EXPORT_CHUNK_BYTES);
        let buffered = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value === undefined) {
            continue;
          }
          let offset = 0;
          while (offset < value.byteLength) {
            const take = Math.min(
              EXPORT_CHUNK_BYTES - buffered,
              value.byteLength - offset,
            );
            buffer.set(value.subarray(offset, offset + take), buffered);
            buffered += take;
            offset += take;
            if (buffered === EXPORT_CHUNK_BYTES) {
              await sendChunk(buffer);
              buffer = new Uint8Array(EXPORT_CHUNK_BYTES);
              buffered = 0;
            }
          }
        }
        if (buffered > 0) {
          await sendChunk(buffer.subarray(0, buffered));
        }
      }
      if (written === 0) {
        // Create an empty destination so the commit rename has a source.
        await sendChunk(new Uint8Array(0));
      }
      if (signal?.aborted) {
        throw abortError();
      }
      const finalPath =
        (await invoke<string | null>("save_binary_end", {
          path,
          commit: true,
        })) ?? path;
      return {
        saved: true,
        fileName: fileNameOf(finalPath, suggestedName),
        path: finalPath,
        usedPicker: true,
      };
    } catch (error) {
      try {
        await invoke("save_binary_end", { path, commit: false });
      } catch {
        // Best-effort cleanup of the partial file.
      }
      throw error;
    }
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
