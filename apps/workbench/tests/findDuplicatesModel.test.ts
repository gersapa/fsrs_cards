import type {
  DuplicateGroupOut,
  DuplicateNoteOut,
  DuplicateScanOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  defaultSelection,
  keeperId,
  mostStudiedNoteId,
  notesToDelete,
  setKeeper,
} from "../src/panels/browse/findDuplicatesModel";

function note(
  noteId: string,
  reps = 0,
  grades: number[] = [],
): DuplicateNoteOut {
  return {
    note_id: noteId,
    guid: noteId,
    deck_id: "deck",
    value: "q-1",
    preview: `preview ${noteId}`,
    card_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    tags: [],
    reps,
    recent_grades: grades,
    last_grade: grades.at(-1) ?? null,
    last_grade_day: grades.length === 0 ? null : "2026-11-30",
  };
}

function group(
  value: string,
  notes: DuplicateNoteOut[],
): DuplicateGroupOut {
  return {
    value,
    display_value: value,
    note_count: notes.length,
    notes,
  };
}

function scan(groups: DuplicateGroupOut[]): DuplicateScanOut {
  return {
    scanned: groups.reduce((total, item) => total + item.note_count, 0),
    group_count: groups.length,
    duplicate_note_count: groups.reduce(
      (total, item) => total + item.note_count - 1,
      0,
    ),
    truncated: false,
    groups,
  };
}

describe("find duplicates selection", () => {
  const groups = [
    group("alpha", [note("a1", 2), note("a2", 12), note("a3", 4)]),
    group("beta", [note("b1", 2), note("b2", 2)]),
    group("gamma", [note("g1"), note("g2")]),
  ];
  const result = scan(groups);

  it("keeps the most reviewed note, ties to the oldest", () => {
    const selection = defaultSelection(result);
    expect(keeperId(selection, groups[0]!)).toBe("a2");
    expect(keeperId(selection, groups[1]!)).toBe("b1");
    expect(keeperId(selection, groups[2]!)).toBe("g1");
  });

  it("deletes every copy that is not a keeper", () => {
    const selection = defaultSelection(result);
    expect(notesToDelete(selection, result).sort()).toEqual([
      "a1",
      "a3",
      "b2",
      "g2",
    ]);
  });

  it("moves the keeper and changes what is deleted", () => {
    const selection = setKeeper(defaultSelection(result), groups[0]!, "a1");
    expect(keeperId(selection, groups[0]!)).toBe("a1");
    expect(notesToDelete(selection, result).sort()).toEqual([
      "a2",
      "a3",
      "b2",
      "g2",
    ]);
  });

  it("marks only a strict most-studied winner", () => {
    expect(mostStudiedNoteId(groups[0]!)).toBe("a2");
    expect(mostStudiedNoteId(groups[1]!)).toBeNull();
    expect(mostStudiedNoteId(groups[2]!)).toBeNull();
  });
});
