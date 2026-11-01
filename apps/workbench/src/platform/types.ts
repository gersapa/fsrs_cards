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
  resolveBackend(): Promise<BackendInfo>;
  restartBackend(): Promise<void>;
  revealPath(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  notify(message: string): Promise<void>;
}
