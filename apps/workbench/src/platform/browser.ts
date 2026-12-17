import { downloadText } from "./download";
import { pickArchiveSetFiles, saveResponseToFile } from "./saveStream";
import { browserStorage, loadSessionToken, saveSessionToken } from "./session";
import type {
  BackendInfo,
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
  RestoreOptions,
  RestoreOutcome,
  SaveTextFileOptions,
  SaveTextFileResult,
} from "./types";

interface SaveFileHandle {
  name: string;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
}

type ShowSaveFilePicker = (options: {
  suggestedName?: string;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<SaveFileHandle>;

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Chromium browsers can prompt for a folder and file name. Returns null when
 * the API is unavailable so the caller can fall back to a normal download.
 */
async function saveWithFilePicker(
  suggestedName: string,
  text: string,
  options: SaveTextFileOptions,
): Promise<SaveTextFileResult | null> {
  const picker = (
    window as unknown as { showSaveFilePicker?: ShowSaveFilePicker }
  ).showSaveFilePicker;
  if (typeof picker !== "function") {
    return null;
  }
  try {
    const handle = await picker({
      suggestedName,
      types: [
        {
          description: options.description,
          accept: { [options.mime]: [`.${options.extension}`] },
        },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return {
      saved: true,
      fileName: handle.name || suggestedName,
      usedPicker: true,
    };
  } catch (error) {
    if (isAbortError(error)) {
      return { saved: false, fileName: suggestedName, usedPicker: true };
    }
    return null;
  }
}

export interface BrowserEnv {
  VITE_API_BASE_URL?: string;
  VITE_API_TOKEN?: string;
}

/**
 * The Playwright worker fixture injects this before the app loads. It is read
 * only in development, so production keeps its normal same-origin /api base.
 */
function runtimeApiBase(): string | undefined {
  const value = import.meta.env.DEV
    ? (globalThis as { __FSRS_API_BASE__?: unknown }).__FSRS_API_BASE__
    : undefined;
  return typeof value === "string" &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(value)
    ? value
    : undefined;
}

function isLoopbackHost(host: string): boolean {
  return (
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "[::1]" ||
    host === "::1"
  );
}

function allowsBuildToken(baseUrl: string): boolean {
  if (baseUrl.startsWith("/")) {
    const host = globalThis.location?.hostname ?? "";
    return isLoopbackHost(host);
  }
  try {
    return isLoopbackHost(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

export function browserBackendInfo(
  env: BrowserEnv = import.meta.env as unknown as BrowserEnv,
): BackendInfo {
  const baseUrl = runtimeApiBase() ?? env.VITE_API_BASE_URL ?? "/api";
  return {
    status: "ready",
    baseUrl,
    token:
      allowsBuildToken(baseUrl) && env.VITE_API_TOKEN
        ? env.VITE_API_TOKEN
        : undefined,
  };
}

export const browserPlatform: PlatformAdapter = {
  canLogin: true,
  canRestoreBackups: false,
  canManageBackupFiles: false,
  canManageProfiles: false,
  async resolveBackend(): Promise<BackendInfo> {
    return browserBackendInfo();
  },
  async restoreBackup(
    _path: string,
    _options: RestoreOptions,
  ): Promise<RestoreOutcome> {
    throw new Error("Restoring backups is only available in the desktop app.");
  },
  async chooseBackupFolder(): Promise<string | null> {
    return null;
  },
  async chooseBackupFile(): Promise<string | null> {
    return null;
  },
  async saveTextFile(
    suggestedName: string,
    text: string,
    options: SaveTextFileOptions,
  ): Promise<SaveTextFileResult> {
    const picked = await saveWithFilePicker(suggestedName, text, options);
    if (picked !== null) {
      return picked;
    }
    downloadText(suggestedName, text, options.mime);
    return { saved: true, fileName: suggestedName };
  },
  async saveBinaryResponse(
    response,
    suggestedName,
    options,
    onProgress,
    signal,
  ) {
    return saveResponseToFile(
      response,
      suggestedName,
      options,
      onProgress,
      signal,
    );
  },
  async resolveArchiveSet(parent, expectedNames) {
    const parts = await pickArchiveSetFiles(expectedNames);
    if (parts === null) {
      return null;
    }
    return { parent, parts };
  },
  async listProfiles(): Promise<ProfilesList> {
    return { activeProfileId: null, profiles: [] };
  },
  async createProfile(_name: string): Promise<ProfileSummary> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async switchProfile(_profileId: string): Promise<void> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async showProfilePicker(): Promise<void> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async syncProfileIdentity(
    _profileId: string,
    _name: string,
    _passwordProtected: boolean,
  ): Promise<void> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async deleteProfile(
    _profileId: string,
    _token: string | null,
  ): Promise<string | null> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async eraseProfile(
    _profileId: string,
    _confirmName: string,
  ): Promise<void> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async renameInactiveProfile(
    _profileId: string,
    _name: string,
  ): Promise<ProfileSummary> {
    throw new Error("Profiles are only available in the desktop app.");
  },
  async forgetProfile(_profileId: string): Promise<void> {
    throw new Error("Profiles are only available in the desktop app.");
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
