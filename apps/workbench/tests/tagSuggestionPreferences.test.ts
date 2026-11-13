import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TAG_SUGGESTION_PREFS,
  TAG_SUGGESTION_PREFERENCES_STORAGE,
  loadTagSuggestionPrefs,
  normalizeTagSuggestionPrefs,
  saveTagSuggestionPrefs,
  subscribeTagSuggestionPrefs,
  type TagSuggestionPrefs,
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

function prefs(overrides: Partial<TagSuggestionPrefs> = {}): TagSuggestionPrefs {
  return { ...DEFAULT_TAG_SUGGESTION_PREFS, ...overrides };
}

describe("tag suggestion preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults editor and media chips to on", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadTagSuggestionPrefs()).toEqual(DEFAULT_TAG_SUGGESTION_PREFS);
    expect(DEFAULT_TAG_SUGGESTION_PREFS).toEqual({
      editorChips: true,
      mediaChips: true,
      mediaMaxSuggestions: 8,
      mediaSemantic: true,
      mediaSemanticThreshold: 30,
      mediaSemanticLimit: 2,
      mediaNoteLimit: 5,
    });
  });

  it("round-trips the off state and media choices", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const next = prefs({
      editorChips: false,
      mediaChips: false,
      mediaMaxSuggestions: 4,
      mediaSemantic: false,
      mediaSemanticThreshold: 55,
      mediaSemanticLimit: 0,
      mediaNoteLimit: 10,
    });

    const saved = saveTagSuggestionPrefs(next);

    expect(saved).toEqual(next);
    expect(
      JSON.parse(storage.values.get(TAG_SUGGESTION_PREFERENCES_STORAGE) ?? ""),
    ).toEqual(saved);
    expect(loadTagSuggestionPrefs()).toEqual(saved);
  });

  it("adds media defaults to an older editor-only payload", () => {
    expect(normalizeTagSuggestionPrefs({ editorChips: false })).toEqual(
      prefs({ editorChips: false }),
    );
  });

  it("normalizes malformed values to defaults", () => {
    expect(normalizeTagSuggestionPrefs({})).toEqual(DEFAULT_TAG_SUGGESTION_PREFS);
    expect(normalizeTagSuggestionPrefs({ editorChips: "yes" })).toEqual(
      DEFAULT_TAG_SUGGESTION_PREFS,
    );
    expect(normalizeTagSuggestionPrefs({ editorChips: 0 })).toEqual(
      DEFAULT_TAG_SUGGESTION_PREFS,
    );
    expect(normalizeTagSuggestionPrefs({ editorChips: false })).toEqual(
      prefs({ editorChips: false }),
    );
    expect(normalizeTagSuggestionPrefs(null)).toEqual(
      DEFAULT_TAG_SUGGESTION_PREFS,
    );
  });

  it("clamps every media numeric value", () => {
    const normalized = normalizeTagSuggestionPrefs({
      mediaMaxSuggestions: 99,
      mediaSemanticThreshold: -10,
      mediaSemanticLimit: 99,
      mediaNoteLimit: 0,
    });
    expect(normalized).toMatchObject({
      mediaMaxSuggestions: 12,
      mediaSemanticThreshold: 0,
      mediaSemanticLimit: 5,
      mediaNoteLimit: 1,
    });
    expect(normalizeTagSuggestionPrefs({ mediaSemanticThreshold: 33 })).toMatchObject(
      { mediaSemanticThreshold: 35 },
    );
    expect(
      normalizeTagSuggestionPrefs({
        mediaMaxSuggestions: 1.6,
        mediaSemanticThreshold: 130,
        mediaSemanticLimit: -1,
        mediaNoteLimit: 99,
      }),
    ).toMatchObject({
      mediaMaxSuggestions: 4,
      mediaSemanticThreshold: 100,
      mediaSemanticLimit: 0,
      mediaNoteLimit: 10,
    });
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribeTagSuggestionPrefs(() => {
      calls += 1;
    });
    saveTagSuggestionPrefs(prefs({ mediaChips: false }));
    expect(calls).toBe(1);
    off();
    saveTagSuggestionPrefs(prefs({ mediaChips: true }));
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
    expect(saveTagSuggestionPrefs(prefs())).toEqual(
      DEFAULT_TAG_SUGGESTION_PREFS,
    );
  });
});
