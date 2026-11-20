import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TRANSFER_BEHAVIOR,
  TRANSFER_BEHAVIOR_KEY,
  loadTransferBehavior,
  normalizeTransferBehavior,
  subscribeTransferBehavior,
  writeTransferBehavior,
} from "../src/panels/transfer/transferBehavior";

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

describe("transfer behavior preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults the header on, semicolon tags, and Auto mode", () => {
    expect(DEFAULT_TRANSFER_BEHAVIOR.csvFirstRowHeader).toBe(true);
    expect(DEFAULT_TRANSFER_BEHAVIOR.csvTagSeparator).toBe("semicolon");
    expect(DEFAULT_TRANSFER_BEHAVIOR.csvHtmlMode).toBe("auto");
    expect(DEFAULT_TRANSFER_BEHAVIOR.csvExistingNotes).toBe("update");
    expect(DEFAULT_TRANSFER_BEHAVIOR.csvCreateMissingDecks).toBe(true);
    expect(DEFAULT_TRANSFER_BEHAVIOR.archiveMode).toBe("auto");
    expect(DEFAULT_TRANSFER_BEHAVIOR.includeLearningProgress).toBe(true);
    expect(DEFAULT_TRANSFER_BEHAVIOR.uworldNoteTypeMode).toBe("embedded");
    expect(loadTransferBehavior(fakeStorage())).toEqual(
      DEFAULT_TRANSFER_BEHAVIOR,
    );
  });

  it("normalizes malformed and out-of-range values", () => {
    const behavior = normalizeTransferBehavior({
      csvFirstRowHeader: "yes",
      csvTagSeparator: "comma",
      csvHtmlMode: "maybe",
      csvExistingNotes: "replace",
      csvCreateMissingDecks: 1,
      csvMatchScope: "deck",
      defaultPriority: 9,
      defaultRetention: 90,
      archiveMode: "overwrite",
      includeLearningProgress: "no",
      notesUpdate: "sometimes",
      noteTypesUpdate: "always",
      uworldNoteTypeMode: "choose",
    });
    expect(behavior.csvFirstRowHeader).toBe(true);
    expect(behavior.csvTagSeparator).toBe("semicolon");
    expect(behavior.csvHtmlMode).toBe("auto");
    expect(behavior.csvExistingNotes).toBe("update");
    expect(behavior.csvCreateMissingDecks).toBe(true);
    expect(behavior.defaultPriority).toBe(3);
    expect(behavior.defaultRetention).toBe("");
    expect(behavior.archiveMode).toBe("auto");
    expect(behavior.includeLearningProgress).toBe(true);
    expect(behavior.notesUpdate).toBe("newer");
    expect(behavior.noteTypesUpdate).toBe("always");
    expect(behavior.uworldNoteTypeMode).toBe("embedded");
  });

  it("round-trips, persists, and notifies subscribers", () => {
    const storage = fakeStorage();
    const listener = vi.fn();
    const unsubscribe = subscribeTransferBehavior(listener);
    writeTransferBehavior(
      {
        ...DEFAULT_TRANSFER_BEHAVIOR,
        csvFirstRowHeader: false,
        csvTagSeparator: "whitespace",
        csvExistingNotes: "duplicate",
        archiveMode: "merge",
        uworldNoteTypeMode: "existing",
      },
      storage,
    );
    expect(storage.values.get(TRANSFER_BEHAVIOR_KEY)).toBeTruthy();
    expect(loadTransferBehavior(storage)).toMatchObject({
      csvFirstRowHeader: false,
      csvTagSeparator: "whitespace",
      csvExistingNotes: "duplicate",
      archiveMode: "merge",
      uworldNoteTypeMode: "existing",
    });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    writeTransferBehavior(DEFAULT_TRANSFER_BEHAVIOR, storage);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps defaults when storage refuses writes", () => {
    const storage = fakeStorage();
    storage.setItem = () => {
      throw new Error("blocked");
    };
    expect(() =>
      writeTransferBehavior(DEFAULT_TRANSFER_BEHAVIOR, storage),
    ).not.toThrow();
    expect(loadTransferBehavior(storage)).toEqual(DEFAULT_TRANSFER_BEHAVIOR);
  });
});
