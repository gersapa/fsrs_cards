import { describe, expect, it } from "vitest";

import {
  loadSessionToken,
  saveSessionToken,
  SESSION_TOKEN_KEY,
  type TokenStorage,
} from "../src/platform/session";
import { tauriPlatform } from "../src/platform/tauri";

class MemoryStorage implements TokenStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

class BlockedStorage implements TokenStorage {
  getItem(): string | null {
    throw new Error("blocked");
  }

  setItem(): void {
    throw new Error("blocked");
  }

  removeItem(): void {
    throw new Error("blocked");
  }
}

describe("session token storage", () => {
  it("saves, loads, and clears the token", () => {
    const storage = new MemoryStorage();
    expect(loadSessionToken(storage)).toBeNull();

    saveSessionToken(storage, "token-1");
    expect(storage.getItem(SESSION_TOKEN_KEY)).toBe("token-1");
    expect(loadSessionToken(storage)).toBe("token-1");

    saveSessionToken(storage, null);
    expect(loadSessionToken(storage)).toBeNull();
  });

  it("treats blocked storage as logged out", () => {
    const storage = new BlockedStorage();
    expect(loadSessionToken(storage)).toBeNull();
    expect(() => saveSessionToken(storage, "token")).not.toThrow();
  });

  it("handles missing storage", () => {
    expect(loadSessionToken(null)).toBeNull();
    expect(() => saveSessionToken(null, "token")).not.toThrow();
  });

  it("keeps the Tauri adapter session-free", () => {
    expect(tauriPlatform.canLogin).toBe(false);
    expect(tauriPlatform.canRestoreBackups).toBe(true);
    expect(tauriPlatform.canManageBackupFiles).toBe(true);
    expect(tauriPlatform.getSessionToken()).toBeNull();
    expect(() => tauriPlatform.setSessionToken("ignored")).not.toThrow();
  });
});
