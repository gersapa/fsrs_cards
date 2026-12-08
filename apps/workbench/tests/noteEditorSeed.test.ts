import type { NoteOut } from "@fsrs-cards/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearNoteEditorSeed,
  primeNoteEditor,
  readNoteEditorSeed,
} from "../src/shell/noteEditorSeed";

function note(noteId: string): NoteOut {
  return {
    note_id: noteId,
    guid: noteId,
    note_type: "basic",
    deck_id: "deck-1",
    fields: { front: "Front", back: "Back" },
    options: [],
    tags: ["tag"],
    importance_tier: null,
    retention_override: null,
    retention_mixed: false,
    revision: 1,
    cards: [],
    content_hash: "",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

describe("note editor seed", () => {
  beforeEach(() => {
    clearNoteEditorSeed();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands over a note primed for the same id", () => {
    const seeded = note("note-1");
    primeNoteEditor(seeded);
    expect(readNoteEditorSeed("note-1")).toBe(seeded);
  });

  it("is idempotent so StrictMode's second effect run still sees it", () => {
    const seeded = note("note-1");
    primeNoteEditor(seeded);
    expect(readNoteEditorSeed("note-1")).toBe(seeded);
    expect(readNoteEditorSeed("note-1")).toBe(seeded);
  });

  it("ignores a seed for another note", () => {
    primeNoteEditor(note("note-1"));
    expect(readNoteEditorSeed("note-2")).toBeNull();
    expect(readNoteEditorSeed("note-1")).not.toBeNull();
  });

  it("expires after fifteen seconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    primeNoteEditor(note("note-1"));
    vi.advanceTimersByTime(14_999);
    expect(readNoteEditorSeed("note-1")).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(readNoteEditorSeed("note-1")).toBeNull();
  });

  it("clears the pending seed", () => {
    primeNoteEditor(note("note-1"));
    clearNoteEditorSeed();
    expect(readNoteEditorSeed("note-1")).toBeNull();
  });
});
