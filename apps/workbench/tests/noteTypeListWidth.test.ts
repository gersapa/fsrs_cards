import { describe, expect, it } from "vitest";

import {
  DEFAULT_NOTE_TYPE_LIST_WIDTH,
  MAX_NOTE_TYPE_LIST_WIDTH,
  MIN_NOTE_TYPE_LIST_WIDTH,
  NOTE_TYPE_LIST_WIDTH_KEY,
  clampNoteTypeListWidth,
  readNoteTypeListWidth,
  saveNoteTypeListWidth,
  type NoteTypeListWidthStorage,
} from "../src/panels/noteTypes/noteTypeListWidth";

function storage(initial?: string): NoteTypeListWidthStorage & {
  value: string | null;
} {
  return {
    value: initial ?? null,
    getItem(key) {
      expect(key).toBe(NOTE_TYPE_LIST_WIDTH_KEY);
      return this.value;
    },
    setItem(key, value) {
      expect(key).toBe(NOTE_TYPE_LIST_WIDTH_KEY);
      this.value = value;
    },
  };
}

describe("note type list width", () => {
  it("clamps to the supported range and the available pane", () => {
    expect(clampNoteTypeListWidth(50)).toBe(MIN_NOTE_TYPE_LIST_WIDTH);
    expect(clampNoteTypeListWidth(9_000)).toBe(MAX_NOTE_TYPE_LIST_WIDTH);
    expect(clampNoteTypeListWidth(Number.NaN)).toBe(
      DEFAULT_NOTE_TYPE_LIST_WIDTH,
    );
    expect(clampNoteTypeListWidth(400, 320)).toBe(320);
    expect(clampNoteTypeListWidth(120, 320)).toBe(MIN_NOTE_TYPE_LIST_WIDTH);
  });

  it("reads the saved width and falls back on missing or bad values", () => {
    expect(readNoteTypeListWidth(storage("345"))).toBe(345);
    expect(readNoteTypeListWidth(storage())).toBe(
      DEFAULT_NOTE_TYPE_LIST_WIDTH,
    );
    expect(readNoteTypeListWidth(storage("wide"))).toBe(
      DEFAULT_NOTE_TYPE_LIST_WIDTH,
    );
    expect(readNoteTypeListWidth(storage("9999"))).toBe(
      MAX_NOTE_TYPE_LIST_WIDTH,
    );
  });

  it("saves a clamped width and survives a failing storage", () => {
    const target = storage();
    saveNoteTypeListWidth(412, target);
    expect(target.value).toBe("412");

    const broken: NoteTypeListWidthStorage = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    expect(readNoteTypeListWidth(broken)).toBe(DEFAULT_NOTE_TYPE_LIST_WIDTH);
    expect(() => saveNoteTypeListWidth(400, broken)).not.toThrow();
  });
});
