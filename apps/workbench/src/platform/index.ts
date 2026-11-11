import { browserPlatform } from "./browser";
import { tauriPlatform } from "./tauri";
import type { PlatformAdapter } from "./types";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function createPlatformAdapter(): PlatformAdapter {
  return isTauri() ? tauriPlatform : browserPlatform;
}

export type {
  BackendConfig,
  BackendInfo,
  BackendStatus,
  BackupMediaFormat,
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
  RestoreOptions,
  RestoreOutcome,
} from "./types";
