import { afterEach, describe, expect, it } from "vitest";

import {
  COMMENTS_WINDOW_GEOMETRY_KEY,
  readCommentsWindowGeometry,
  saveCommentsWindowGeometry,
} from "../src/panels/documents/commentsWindowPreferences";
import { setProfileStorageScope } from "../src/shell/profileStorage";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

afterEach(() => {
  setProfileStorageScope(null, false);
});

describe("comments window geometry preference", () => {
  it("round-trips position and size through the active profile", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    saveCommentsWindowGeometry(
      { x: 10.4, y: 20.6, width: 380.4, height: 340.6 },
      storage,
    );
    expect(
      storage.getItem(`fsrs-cards.profile.user-1.${COMMENTS_WINDOW_GEOMETRY_KEY}`),
    ).not.toBeNull();
    expect(readCommentsWindowGeometry(storage)).toEqual({
      x: 10,
      y: 21,
      width: 380,
      height: 341,
    });
  });

  it("isolates profiles from each other", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    saveCommentsWindowGeometry(
      { x: 1, y: 2, width: 300, height: 240 },
      storage,
    );
    setProfileStorageScope("user-2", true);
    expect(readCommentsWindowGeometry(storage)).toBeNull();
  });
});
