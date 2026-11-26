import { afterEach, describe, expect, it } from "vitest";

import {
  clearUnscopedProfileStorage,
  deviceStorage,
  migrateLegacyProfileStorage,
  profileStorage,
  setProfileStorageScope,
} from "../src/shell/profileStorage";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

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

afterEach(() => {
  setProfileStorageScope(null, false);
});

describe("profileStorage", () => {
  it("returns the raw storage when no profile scope is active", () => {
    const storage = new MemoryStorage();
    expect(profileStorage(storage)).toBe(storage);
    expect(deviceStorage(storage)).toBe(storage);
  });

  it("prefixes keys with the active profile user id", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    profileStorage(storage)?.setItem("fsrs-cards.theme.v1", "dark");
    expect(storage.getItem("fsrs-cards.profile.user-1.fsrs-cards.theme.v1")).toBe(
      "dark",
    );
    expect(storage.getItem("fsrs-cards.theme.v1")).toBeNull();
  });

  it("clears unscoped account data but keeps scoped keys", () => {
    const storage = new MemoryStorage();
    storage.setItem("fsrs-cards.assistant.conversations.v1", "[]");
    storage.setItem("fsrs-cards.assistant.model.anthropic.v1", "model");
    storage.setItem("fsrs-cards.browse.saved-searches", "[]");
    storage.setItem(
      "fsrs-cards.profile.user-1.fsrs-cards.assistant.conversations.v1",
      "keep",
    );

    clearUnscopedProfileStorage(storage);

    expect(storage.getItem("fsrs-cards.assistant.conversations.v1")).toBeNull();
    expect(
      storage.getItem("fsrs-cards.assistant.model.anthropic.v1"),
    ).toBeNull();
    expect(storage.getItem("fsrs-cards.browse.saved-searches")).toBeNull();
    expect(
      storage.getItem(
        "fsrs-cards.profile.user-1.fsrs-cards.assistant.conversations.v1",
      ),
    ).toBe("keep");
  });

  it("isolates profiles from each other", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    profileStorage(storage)?.setItem("key", "one");
    setProfileStorageScope("user-2", true);
    expect(profileStorage(storage)?.getItem("key")).toBeNull();
    profileStorage(storage)?.setItem("key", "two");
    setProfileStorageScope("user-1", true);
    expect(profileStorage(storage)?.getItem("key")).toBe("one");
  });

  it("clear removes only the active profile's keys", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    profileStorage(storage)?.setItem("a", "1");
    storage.setItem("device-key", "keep");
    setProfileStorageScope("user-2", true);
    profileStorage(storage)?.setItem("b", "2");
    setProfileStorageScope("user-1", true);
    profileStorage(storage)?.clear();
    expect(profileStorage(storage)?.getItem("a")).toBeNull();
    expect(storage.getItem("device-key")).toBe("keep");
    setProfileStorageScope("user-2", true);
    expect(profileStorage(storage)?.getItem("b")).toBe("2");
  });

  it("enumerates only scoped keys", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    profileStorage(storage)?.setItem("a", "1");
    profileStorage(storage)?.setItem("b", "2");
    expect(profileStorage(storage)?.length).toBe(2);
    expect(profileStorage(storage)?.key(0)).toBe("a");
  });
});

describe("migrateLegacyProfileStorage", () => {
  it("copies legacy profile keys into the first profile only", () => {
    const storage = new MemoryStorage();
    storage.setItem("fsrs-cards.browse.saved-searches", "[]");
    storage.setItem("fsrs-cards.assistant.api-key.openai.v1", "sk-test");
    storage.setItem("fsrs-cards.fast-add.last-deck.v1.user-1", "deck-1");
    storage.setItem("fsrs-cards.theme.v1", "dark");

    expect(migrateLegacyProfileStorage("user-1", storage)).toBe(true);
    setProfileStorageScope("user-1", true);
    expect(profileStorage(storage)?.getItem("fsrs-cards.browse.saved-searches")).toBe(
      "[]",
    );
    expect(
      profileStorage(storage)?.getItem(
        "fsrs-cards.assistant.api-key.openai.v1",
      ),
    ).toBe("sk-test");
    expect(
      profileStorage(storage)?.getItem("fsrs-cards.fast-add.last-deck.v1"),
    ).toBe("deck-1");
    // Device keys are not copied into a profile namespace.
    expect(profileStorage(storage)?.getItem("fsrs-cards.theme.v1")).toBeNull();

    setProfileStorageScope("user-2", true);
    expect(profileStorage(storage)?.getItem("fsrs-cards.browse.saved-searches")).toBeNull();
    expect(migrateLegacyProfileStorage("user-2", storage)).toBe(true);
    expect(profileStorage(storage)?.getItem("fsrs-cards.browse.saved-searches")).toBeNull();
  });

  it("is idempotent and keeps an existing scoped value", () => {
    const storage = new MemoryStorage();
    storage.setItem("fsrs-cards.browse.saved-searches", "legacy");
    storage.setItem(
      "fsrs-cards.profile.user-1.fsrs-cards.browse.saved-searches",
      "already",
    );
    expect(migrateLegacyProfileStorage("user-1", storage)).toBe(true);
    setProfileStorageScope("user-1", true);
    expect(profileStorage(storage)?.getItem("fsrs-cards.browse.saved-searches")).toBe(
      "already",
    );
    expect(migrateLegacyProfileStorage("user-1", storage)).toBe(true);
  });
});
