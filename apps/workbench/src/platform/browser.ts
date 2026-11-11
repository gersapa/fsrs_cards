import { browserStorage, loadSessionToken, saveSessionToken } from "./session";
import type {
  BackendInfo,
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
  RestoreOptions,
  RestoreOutcome,
} from "./types";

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
