export type BackendStatus = "starting" | "ready" | "error" | "profiles";

export interface RestoreOutcome {
  restored: boolean;
  backendRestarted: boolean;
  message: string;
}

export type BackupMediaFormat = "none" | "legacy" | "current";

export interface RestoreOptions {
  expectMedia: BackupMediaFormat;
  isFolder: boolean;
  expectedLibraryId?: string | null;
}

export interface BackendConfig {
  baseUrl: string;
  token?: string;
}

export interface SaveTextFileOptions {
  mime: string;
  description: string;
  extension: string;
}

export interface SaveTextFileResult {
  saved: boolean;
  fileName: string;
  /** Full path when the platform reports it (desktop Save As). */
  path?: string;
  /** True when a native/File System Access picker chose the location. */
  usedPicker?: boolean;
}

export interface SaveBinaryOptions {
  mime: string;
  description: string;
  extension: string;
}

export interface SaveBinaryResult {
  saved: boolean;
  fileName: string;
  path?: string;
  usedPicker?: boolean;
}

export interface ArchiveSetFiles {
  parent: File;
  parts: File[];
}

export interface BackendInfo extends BackendConfig {
  status: BackendStatus;
  error?: string;
  logPath?: string;
  libraryPath?: string;
  profileId?: string;
  profileName?: string;
  profilesManaged?: boolean;
}

export interface ProfileSummary {
  id: string;
  name: string;
  active: boolean;
  locked: boolean;
  missing: boolean;
  legacyDefault: boolean;
  lastUsedAt: number;
}

export interface ProfilesList {
  activeProfileId: string | null;
  profiles: ProfileSummary[];
}

export interface PlatformAdapter {
  readonly canLogin: boolean;
  readonly canRestoreBackups: boolean;
  readonly canManageBackupFiles: boolean;
  readonly canManageProfiles: boolean;
  resolveBackend(): Promise<BackendInfo>;
  restartBackend(): Promise<void>;
  restoreBackup(
    path: string,
    options: RestoreOptions,
  ): Promise<RestoreOutcome>;
  chooseBackupFolder(): Promise<string | null>;
  chooseBackupFile(): Promise<string | null>;
  /** Save text through a name/folder prompt; `saved` is false when canceled. */
  saveTextFile(
    suggestedName: string,
    text: string,
    options: SaveTextFileOptions,
  ): Promise<SaveTextFileResult>;
  /**
   * Save a response body as a binary file, cleaning up a partial write.
   * Desktop platforms stream the body in chunks and stop when `signal` aborts.
   */
  saveBinaryResponse(
    response: Response,
    suggestedName: string,
    options: SaveBinaryOptions,
    onProgress?: (bytes: number) => void,
    signal?: AbortSignal,
  ): Promise<SaveBinaryResult>;
  /**
   * Resolve sibling split-set files. The caller supplies the expected part
   * names from the parent's manifest; the platform asks for the folder
   * (browser) or resolves siblings (desktop).
   */
  resolveArchiveSet(
    parent: File,
    expectedNames: string[],
  ): Promise<ArchiveSetFiles | null>;
  listProfiles(): Promise<ProfilesList>;
  createProfile(name: string): Promise<ProfileSummary>;
  switchProfile(profileId: string): Promise<void>;
  showProfilePicker(): Promise<void>;
  syncProfileIdentity(
    profileId: string,
    name: string,
    passwordProtected: boolean,
  ): Promise<void>;
  deleteProfile(profileId: string, token: string | null): Promise<string | null>;
  eraseProfile(profileId: string, confirmName: string): Promise<void>;
  renameInactiveProfile(
    profileId: string,
    name: string,
  ): Promise<ProfileSummary>;
  forgetProfile(profileId: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  getSessionToken(): string | null;
  setSessionToken(token: string | null): void;
  openExternal(url: string): Promise<void>;
  notify(message: string): Promise<void>;
}
