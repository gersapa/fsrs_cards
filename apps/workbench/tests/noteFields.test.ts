import { describe, expect, it } from "vitest";

import {
  normalizeNoteFieldName,
  noteFieldKind,
  noteFieldRole,
} from "../src/noteTypes/noteFields";

describe("note field names", () => {
  it("recognises the user-note aliases", () => {
    for (const name of ["User Note", "user_note", "user-notes", "USER  NOTES"]) {
      expect(noteFieldRole(name)).toBe("user");
    }
  });

  it("recognises the AI-note aliases", () => {
    for (const name of ["AI Note", "ai_note", "agent_notes", "Agent-Note"]) {
      expect(noteFieldRole(name)).toBe("ai");
    }
  });

  it("folds Unicode width and separators", () => {
    expect(normalizeNoteFieldName("  Agent__Notes ")).toBe("agent notes");
    expect(noteFieldRole("ＡＩ　Ｎｏｔｅ")).toBe("ai");
  });

  it("rejects unrelated names, including a bare note", () => {
    for (const name of ["Note", "notes", "front", "back", "User Notes 2", "AINote"]) {
      expect(noteFieldRole(name)).toBeNull();
    }
  });

  it("maps roles to the segment kinds", () => {
    expect(noteFieldKind("User Note")).toBe("user_note");
    expect(noteFieldKind("agent_notes")).toBe("ai_note");
    expect(noteFieldKind("front")).toBeNull();
  });
});
