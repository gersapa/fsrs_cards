import { beforeEach, describe, expect, it } from "vitest";

import {
  clearEditingNoteSubject,
  getEditingNoteSubject,
  resetEditingNoteSubject,
  setEditingNoteSubject,
  type EditingNoteSubject,
} from "../src/shell/editingNoteScope";

const subject: EditingNoteSubject = {
  noteId: "n1",
  noteTypeKey: "basic_user_ai_note",
  noteTypeName: "Basic with user and AI note field",
  fieldNames: ["front", "back", "AI Note"],
  label: "Basic with user and AI note field",
  dirty: false,
};

describe("editing note scope", () => {
  beforeEach(() => {
    resetEditingNoteSubject();
  });

  it("publishes and resets the open note", () => {
    expect(getEditingNoteSubject()).toBeNull();
    const owner = Symbol("notes");
    setEditingNoteSubject(owner, subject);
    expect(getEditingNoteSubject()).toEqual(subject);
    resetEditingNoteSubject();
    expect(getEditingNoteSubject()).toBeNull();
  });

  it("does not let another pane clear the active note", () => {
    const owner = Symbol("notes");
    setEditingNoteSubject(owner, subject);

    clearEditingNoteSubject(Symbol("other"));
    expect(getEditingNoteSubject()).toEqual(subject);

    clearEditingNoteSubject(owner);
    expect(getEditingNoteSubject()).toBeNull();
  });
});
