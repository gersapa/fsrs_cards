import type {
  DuplicateGroupOut,
  DuplicateNoteOut,
  DuplicateScanOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  defaultSelection,
  groupCheckState,
  selectedNoteIds,
  setAllChecked,
  setGroupChecked,
  setKeeper,
  toggleNote,
} from "../src/panels/browse/findDuplicatesModel";

function note(noteId: string): DuplicateNoteOut {
  return {
    note_id: noteId,
    guid: noteId,
    deck_id: "deck",
    value: "q-1",
    preview: `preview ${noteId}`,
    card_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    tags: [],
  };
}

function group(value: string, ids: string[]): DuplicateGroupOut {
  return {
    value,
    display_value: value,
    note_count: ids.length,
    notes: ids.map(note),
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
    group("alpha", ["a1", "a2", "a3"]),
    group("beta", ["b1", "b2"]),
  ];
  const result = scan(groups);

  it("checks every copy and keeps the oldest note", () => {
    const selection = defaultSelection(result);
    expect([...selection.checked].sort()).toEqual(["a2", "a3", "b2"]);
    expect(selection.keepers.get("alpha")).toBe("a1");
    expect(selection.keepers.get("beta")).toBe("b1");
    expect(selectedNoteIds(selection).sort()).toEqual(["a2", "a3", "b2"]);
  });

  it("toggles one copy without touching the others", () => {
    const selection = toggleNote(defaultSelection(result), "a2");
    expect(selection.checked.has("a2")).toBe(false);
    expect(selection.checked.has("a3")).toBe(true);
    expect(toggleNote(selection, "a2").checked.has("a2")).toBe(true);
  });

  it("moves the keeper and rechecks the old keeper", () => {
    const selection = setKeeper(defaultSelection(result), groups[0]!, "a3");
    expect(selection.keepers.get("alpha")).toBe("a3");
    expect(selection.checked.has("a3")).toBe(false);
    expect(selection.checked.has("a1")).toBe(true);
    expect(selection.checked.has("a2")).toBe(true);
  });

  it("selects and clears one group", () => {
    const cleared = setGroupChecked(defaultSelection(result), groups[0]!, false);
    expect(cleared.checked.has("a2")).toBe(false);
    expect(cleared.checked.has("a3")).toBe(false);
    expect(cleared.checked.has("b2")).toBe(true);

    const all = setGroupChecked(cleared, groups[0]!, true);
    expect([...all.checked].sort()).toEqual(["a2", "a3", "b2"]);
  });

  it("selects and clears every group", () => {
    expect([...setAllChecked(defaultSelection(result), result, false).checked])
      .toEqual([]);
    expect(
      [...setAllChecked(defaultSelection(result), result, true).checked].sort(),
    ).toEqual(["a2", "a3", "b2"]);
  });

  it("reports all, some, or none of a group's copies", () => {
    const selection = defaultSelection(result);
    expect(groupCheckState(selection, groups[0]!)).toBe("all");
    const partial = toggleNote(selection, "a2");
    expect(groupCheckState(partial, groups[0]!)).toBe("some");
    expect(
      groupCheckState(setGroupChecked(partial, groups[0]!, false), groups[0]!),
    ).toBe("none");
  });
});
