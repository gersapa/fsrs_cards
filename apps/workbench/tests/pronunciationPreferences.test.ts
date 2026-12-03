import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRONUNCIATION_PREFERENCES,
  PRONUNCIATION_PREFERENCES_STORAGE,
  loadPronunciationPreferences,
  normalizePronunciationPreferences,
  savePronunciationPreferences,
} from "../src/shell/pronunciationPreferences";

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

describe("pronunciation preferences", () => {
  it("defaults to disabled English at normal speed", () => {
    expect(normalizePronunciationPreferences(null)).toEqual(
      DEFAULT_PRONUNCIATION_PREFERENCES,
    );
  });

  it("normalizes language, voice, and rate", () => {
    expect(
      normalizePronunciationPreferences({
        enabled: true,
        language: " EN-us ",
        voiceId: " en_US-voice ",
        rate: 9,
      }),
    ).toEqual({
      enabled: true,
      language: "en-us",
      voiceId: "en_US-voice",
      rate: 2,
      delayMs: 0,
    });
  });

  it("clamps the pre-playback pause", () => {
    expect(
      normalizePronunciationPreferences({ delayMs: -20 }).delayMs,
    ).toBe(0);
    expect(
      normalizePronunciationPreferences({ delayMs: 9000 }).delayMs,
    ).toBe(5000);
    expect(
      normalizePronunciationPreferences({ delayMs: 299.6 }).delayMs,
    ).toBe(300);
  });

  it("clamps speed below the minimum", () => {
    expect(
      normalizePronunciationPreferences({ rate: 0.1 }).rate,
    ).toBe(0.5);
  });

  it("falls back for an invalid language", () => {
    expect(
      normalizePronunciationPreferences({ language: "not a language!" })
        .language,
    ).toBe("en");
  });

  it("saves and loads through profile storage", () => {
    const storage = new MemoryStorage();

    const saved = savePronunciationPreferences(
      { enabled: true, language: "de", voiceId: "de_voice" },
      storage,
    );

    expect(saved.enabled).toBe(true);
    expect(
      loadPronunciationPreferences(storage),
    ).toEqual(saved);
    expect(
      JSON.parse(storage.getItem(PRONUNCIATION_PREFERENCES_STORAGE) ?? "{}"),
    ).toEqual(saved);
  });
});
