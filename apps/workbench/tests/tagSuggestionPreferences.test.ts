import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TAG_SUGGESTION_PREFS,
  TAG_SUGGESTION_PREFERENCES_STORAGE,
  loadTagSuggestionPrefs,
  normalizeTagSuggestionPrefs,
  saveTagSuggestionPrefs,
  subscribeTagSuggestionPrefs,
} from "../src/tagSuggestions/tagSuggestionPreferences";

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

describe("tag suggestion preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults editor chips to on", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadTagSuggestionPrefs()).toEqual(DEFAULT_TAG_SUGGESTION_PREFS);
    expect(DEFAULT_TAG_SUGGESTION_PREFS).toEqual({ editorChips: true });
  });

  it("round-trips the off state", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    const saved = saveTagSuggestionPrefs({ editorChips: false });

    expect(saved).toEqual({ editorChips: false });
    expect(
      JSON.parse(storage.values.get(TAG_SUGGESTION_PREFERENCES_STORAGE) ?? ""),
    ).toEqual(saved);
    expect(loadTagSuggestionPrefs()).toEqual(saved);
  });

  it("normalizes malformed values to on", () => {
    expect(normalizeTagSuggestionPrefs({})).toEqual({ editorChips: true });
    expect(normalizeTagSuggestionPrefs({ editorChips: "yes" })).toEqual({
      editorChips: true,
    });
    expect(normalizeTagSuggestionPrefs({ editorChips: 0 })).toEqual({
      editorChips: true,
    });
    expect(normalizeTagSuggestionPrefs({ editorChips: false })).toEqual({
      editorChips: false,
    });
    expect(normalizeTagSuggestionPrefs(null)).toEqual({ editorChips: true });
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribeTagSuggestionPrefs(() => {
      calls += 1;
    });
    saveTagSuggestionPrefs({ editorChips: false });
    expect(calls).toBe(1);
    off();
    saveTagSuggestionPrefs({ editorChips: true });
    expect(calls).toBe(1);
  });

  it("survives unavailable storage", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadTagSuggestionPrefs()).toEqual(DEFAULT_TAG_SUGGESTION_PREFS);
    expect(saveTagSuggestionPrefs({ editorChips: true })).toEqual({
      editorChips: true,
    });
  });
});
