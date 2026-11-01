export type BackendStatus = "starting" | "ready" | "error";

export interface RestoreOutcome {
  restored: boolean;
  backendRestarted: boolean;
  message: string;
}

export interface BackendConfig {
  baseUrl: string;
  token?: string;
}

export interface BackendInfo extends BackendConfig {
  status: BackendStatus;
  error?: string;
  logPath?: string;
  libraryPath?: string;
}

export interface PlatformAdapter {
  readonly canLogin: boolean;
  readonly canRestoreBackups: boolean;
  resolveBackend(): Promise<BackendInfo>;
  restartBackend(): Promise<void>;
  restoreBackup(name: string): Promise<RestoreOutcome>;
  revealPath(path: string): Promise<void>;
  getSessionToken(): string | null;
  setSessionToken(token: string | null): void;
  openExternal(url: string): Promise<void>;
  notify(message: string): Promise<void>;
}
