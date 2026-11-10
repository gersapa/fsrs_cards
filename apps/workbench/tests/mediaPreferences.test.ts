import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_MEDIA_LIBRARY_PREFS,
  MEDIA_LIBRARY_PREFERENCES_STORAGE,
  loadMediaLibraryPrefs,
  normalizeMediaLibraryPrefs,
  saveMediaLibraryPrefs,
  subscribeMediaLibraryPrefs,
} from "../src/panels/media/mediaPreferences";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

describe("media library preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to a list sorted newest first", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadMediaLibraryPrefs()).toEqual(DEFAULT_MEDIA_LIBRARY_PREFS);
    expect(DEFAULT_MEDIA_LIBRARY_PREFS).toEqual({
      view: "list",
      sort: "created",
      direction: "desc",
      pageSize: 50,
      detailsOpen: false,
    });
  });

  it("round-trips and notifies subscribers", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const listener = vi.fn();
    const unsubscribe = subscribeMediaLibraryPrefs(listener);

    const saved = saveMediaLibraryPrefs({
      view: "grid",
      sort: "name",
      direction: "asc",
      pageSize: 100,
      detailsOpen: true,
    });

    expect(saved.view).toBe("grid");
    expect(
      JSON.parse(storage.values.get(MEDIA_LIBRARY_PREFERENCES_STORAGE) ?? ""),
    ).toEqual(saved);
    expect(loadMediaLibraryPrefs()).toEqual(saved);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("normalizes malformed values", () => {
    expect(
      normalizeMediaLibraryPrefs({
        view: "columns",
        sort: "colour",
        direction: "sideways",
        pageSize: 30,
        detailsOpen: "yes",
      }),
    ).toEqual(DEFAULT_MEDIA_LIBRARY_PREFS);
    expect(normalizeMediaLibraryPrefs({ pageSize: 25 }).pageSize).toBe(25);
    expect(
      normalizeMediaLibraryPrefs({ pageSize: 100, detailsOpen: true }),
    ).toMatchObject({ pageSize: 100, detailsOpen: true });
    expect(loadMediaLibraryPrefs()).toEqual(DEFAULT_MEDIA_LIBRARY_PREFS);
  });
});
