import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDY_MODE,
  loadStudyMode,
  saveStudyMode,
  STUDY_MODE_STORAGE,
} from "../src/shell/studyMode";
import {
  setPendingBrowseSearchIntent,
  takePendingBrowseSearchIntent,
} from "../src/shell/browseSearchIntent";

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

describe("study mode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to SRS", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(DEFAULT_STUDY_MODE).toBe("srs");
    expect(loadStudyMode()).toBe("srs");
  });

  it("round-trips a selection", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    saveStudyMode("exam");
    expect(storage.values.get(STUDY_MODE_STORAGE)).toBe('"exam"');
    expect(loadStudyMode()).toBe("exam");
  });

  it("ignores malformed values", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [STUDY_MODE_STORAGE]: '"turbo"' }),
    );
    expect(loadStudyMode()).toBe("srs");
    vi.stubGlobal("localStorage", fakeStorage({ [STUDY_MODE_STORAGE]: "nope" }));
    expect(loadStudyMode()).toBe("srs");
  });
});

describe("browse search intent", () => {
  it("is take-once", () => {
    expect(takePendingBrowseSearchIntent()).toBeNull();
    setPendingBrowseSearchIntent({ query: "is:due" });
    expect(takePendingBrowseSearchIntent()).toEqual({ query: "is:due" });
    expect(takePendingBrowseSearchIntent()).toBeNull();
  });

  it("keeps focus without a query", () => {
    setPendingBrowseSearchIntent({ focusSearch: true });
    expect(takePendingBrowseSearchIntent()).toEqual({ focusSearch: true });
  });
});
