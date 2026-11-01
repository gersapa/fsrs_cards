export type BackendStatus = "starting" | "ready" | "error";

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
  resolveBackend(): Promise<BackendInfo>;
  restartBackend(): Promise<void>;
  revealPath(path: string): Promise<void>;
  getSessionToken(): string | null;
  setSessionToken(token: string | null): void;
  openExternal(url: string): Promise<void>;
  notify(message: string): Promise<void>;
}
