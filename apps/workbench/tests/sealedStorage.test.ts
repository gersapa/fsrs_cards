import { beforeEach, describe, expect, it } from "vitest";

import {
  clearHostedStorageKey,
  sealHostedStorage,
  unlockHostedStorage,
} from "../src/shell/sealedStorage";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function sealedValues(storage: MemoryStorage, userId: string): string[] {
  const prefix = `fsrs-cards.sealed.${userId}.`;
  return [...Array(storage.length).keys()]
    .map((index) => storage.key(index))
    .filter((key): key is string => key !== null && key.startsWith(prefix))
    .map((key) => storage.getItem(key) ?? "");
}

function keyBytes(seed: number): string {
  const bytes = new Uint8Array(32);
  bytes.fill(seed);
  return btoa(String.fromCharCode(...bytes));
}

describe("sealed hosted storage", () => {
  beforeEach(() => {
    clearHostedStorageKey();
  });

  it("seals plaintext on sign-out and restores it on sign-in", async () => {
    const storage = new MemoryStorage();
    storage.setItem("fsrs-cards.profile.user-a.assistant.api-key.v1", "secret");
    storage.setItem("fsrs-cards.profile.user-a.search.v1", "query");
    storage.setItem("fsrs-cards.profile.user-b.search.v1", "other");

    const key = keyBytes(7);
    await expect(unlockHostedStorage("user-a", key, storage)).resolves.toBe(false);
    await expect(sealHostedStorage("user-a", storage)).resolves.toBe(true);

    expect(storage.getItem("fsrs-cards.profile.user-a.assistant.api-key.v1")).toBeNull();
    expect(storage.getItem("fsrs-cards.profile.user-a.search.v1")).toBeNull();
    expect(storage.getItem("fsrs-cards.profile.user-b.search.v1")).toBe("other");
    const sealed = sealedValues(storage, "user-a");
    expect(sealed).toHaveLength(1);
    expect(sealed[0]).not.toContain("secret");

    clearHostedStorageKey();
    await expect(unlockHostedStorage("user-a", key, storage)).resolves.toBe(true);
    expect(storage.getItem("fsrs-cards.profile.user-a.assistant.api-key.v1")).toBe(
      "secret",
    );
    expect(storage.getItem("fsrs-cards.profile.user-a.search.v1")).toBe("query");
    expect(sealedValues(storage, "user-a")).toHaveLength(0);
  });

  it("does not destroy the sealed blob with the wrong key", async () => {
    const storage = new MemoryStorage();
    storage.setItem("fsrs-cards.profile.user-a.search.v1", "query");

    const sealKey = keyBytes(1);
    await unlockHostedStorage("user-a", sealKey, storage);
    await sealHostedStorage("user-a", storage);
    const sealed = sealedValues(storage, "user-a");
    expect(sealed).toHaveLength(1);

    clearHostedStorageKey();
    await expect(
      unlockHostedStorage("user-a", keyBytes(2), storage),
    ).resolves.toBe(false);
    expect(sealedValues(storage, "user-a")).toEqual(sealed);
  });
});
