import { afterEach, describe, expect, it } from "vitest";

import {
  PREVIEW_WINDOW_GEOMETRY_KEY,
  readPreviewWindowGeometry,
  savePreviewWindowGeometry,
} from "../src/noteEditor/previewWindowPreferences";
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

describe("preview window geometry preference", () => {
  it("round-trips position and size through the active profile", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    savePreviewWindowGeometry(
      { x: 10.4, y: 20.6, width: 600.4, height: 500.6 },
      storage,
    );
    expect(
      storage.getItem(`fsrs-cards.profile.user-1.${PREVIEW_WINDOW_GEOMETRY_KEY}`),
    ).not.toBeNull();
    expect(readPreviewWindowGeometry(storage)).toEqual({
      x: 10,
      y: 21,
      width: 600,
      height: 501,
    });
  });

  it("isolates profiles from each other", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    savePreviewWindowGeometry(
      { x: 1, y: 2, width: 500, height: 400 },
      storage,
    );
    setProfileStorageScope("user-2", true);
    expect(readPreviewWindowGeometry(storage)).toBeNull();
    savePreviewWindowGeometry(
      { x: 3, y: 4, width: 700, height: 500 },
      storage,
    );
    expect(readPreviewWindowGeometry(storage)).toEqual({
      x: 3,
      y: 4,
      width: 700,
      height: 500,
    });
    setProfileStorageScope("user-1", true);
    expect(readPreviewWindowGeometry(storage)).toEqual({
      x: 1,
      y: 2,
      width: 500,
      height: 400,
    });
  });

  it("uses the raw storage when no profile scope is active", () => {
    const storage = new MemoryStorage();
    savePreviewWindowGeometry(
      { x: 5, y: 6, width: 500, height: 400 },
      storage,
    );
    expect(storage.getItem(PREVIEW_WINDOW_GEOMETRY_KEY)).not.toBeNull();
    expect(readPreviewWindowGeometry(storage)).toEqual({
      x: 5,
      y: 6,
      width: 500,
      height: 400,
    });
  });

  it("ignores malformed and non-positive values", () => {
    const storage = new MemoryStorage();
    storage.setItem(PREVIEW_WINDOW_GEOMETRY_KEY, "not json");
    expect(readPreviewWindowGeometry(storage)).toBeNull();
    storage.setItem(
      PREVIEW_WINDOW_GEOMETRY_KEY,
      JSON.stringify({ x: 1, y: 2, width: -1, height: 10 }),
    );
    expect(readPreviewWindowGeometry(storage)).toBeNull();
    expect(readPreviewWindowGeometry(null)).toBeNull();
  });
});
