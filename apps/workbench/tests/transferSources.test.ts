import { describe, expect, it } from "vitest";

import {
  EMPTY_TRANSFER_SOURCES,
  MAX_RECENT_SOURCES,
  MAX_SOURCE_LENGTH,
  TRANSFER_SOURCES_KEY,
  loadTransferSources,
  rememberTransferSource,
  sourceSuggestions,
} from "../src/panels/transfer/transferSources";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage: Storage & { values: Map<string, string> } = {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
  return storage;
}

describe("transfer source memory", () => {
  it("starts empty and survives invalid payloads", () => {
    expect(loadTransferSources(fakeStorage())).toEqual(
      EMPTY_TRANSFER_SOURCES,
    );
    expect(
      loadTransferSources(
        fakeStorage({ [TRANSFER_SOURCES_KEY]: "{not json" }),
      ),
    ).toEqual(EMPTY_TRANSFER_SOURCES);
  });

  it("remembers the last source and dedupes the recent list", () => {
    const storage = fakeStorage();
    rememberTransferSource("UWorld Step 1", storage);
    rememberTransferSource("UWorld Step 2", storage);
    const sources = rememberTransferSource("  UWorld Step 1  ", storage);
    expect(sources.last).toBe("UWorld Step 1");
    expect(sources.recent).toEqual(["UWorld Step 1", "UWorld Step 2"]);
    expect(loadTransferSources(storage)).toEqual(sources);
  });

  it("trims, caps, and suggests sources", () => {
    const storage = fakeStorage();
    rememberTransferSource("x".repeat(MAX_SOURCE_LENGTH + 10), storage);
    const sources = loadTransferSources(storage);
    expect(sources.last).toHaveLength(MAX_SOURCE_LENGTH);

    for (let index = 0; index <= MAX_RECENT_SOURCES + 2; index += 1) {
      rememberTransferSource(`source-${index}`, storage);
    }
    const many = loadTransferSources(storage);
    expect(many.recent).toHaveLength(MAX_RECENT_SOURCES);
    expect(many.last).toBe(`source-${MAX_RECENT_SOURCES + 2}`);
    expect(sourceSuggestions(many)).toHaveLength(MAX_RECENT_SOURCES);
  });

  it("does not remember an empty source", () => {
    const storage = fakeStorage();
    rememberTransferSource("UWorld Step 1", storage);
    const sources = rememberTransferSource("   ", storage);
    expect(sources.last).toBe("UWorld Step 1");
  });
});
