/**
 * Pure selection model for the Find Duplicates dialog.
 *
 * A group's oldest note is the default keeper. Every other note is checked
 * for the Recycle Bin until the user changes the keeper or clears a checkbox.
 * Keeping this here keeps the dialog's rendering free of selection rules.
 */

import type { DuplicateGroupOut, DuplicateScanOut } from "@fsrs-cards/api-client";

export interface DuplicateSelection {
  /** Note ids that will be moved to the Recycle Bin. */
  readonly checked: ReadonlySet<string>;
  /** Group value -> keeper note id. */
  readonly keepers: ReadonlyMap<string, string>;
}

export function defaultSelection(scan: DuplicateScanOut): DuplicateSelection {
  const keepers = new Map<string, string>();
  const checked = new Set<string>();
  for (const group of scan.groups) {
    const keeper = group.notes[0]?.note_id;
    if (keeper === undefined) {
      continue;
    }
    keepers.set(group.value, keeper);
    for (const note of group.notes) {
      if (note.note_id !== keeper) {
        checked.add(note.note_id);
      }
    }
  }
  return { checked, keepers };
}

export function selectedNoteIds(selection: DuplicateSelection): string[] {
  return [...selection.checked];
}

export function toggleNote(
  selection: DuplicateSelection,
  noteId: string,
): DuplicateSelection {
  const checked = new Set(selection.checked);
  if (checked.has(noteId)) {
    checked.delete(noteId);
  } else {
    checked.add(noteId);
  }
  return { checked, keepers: selection.keepers };
}

/** Make `noteId` the keeper; every other note in its group becomes checked. */
export function setKeeper(
  selection: DuplicateSelection,
  group: DuplicateGroupOut,
  noteId: string,
): DuplicateSelection {
  const keepers = new Map(selection.keepers);
  keepers.set(group.value, noteId);
  const checked = new Set(selection.checked);
  for (const note of group.notes) {
    if (note.note_id === noteId) {
      checked.delete(note.note_id);
    } else {
      checked.add(note.note_id);
    }
  }
  return { checked, keepers };
}

export function setGroupChecked(
  selection: DuplicateSelection,
  group: DuplicateGroupOut,
  checked: boolean,
): DuplicateSelection {
  const next = new Set(selection.checked);
  const keeper = selection.keepers.get(group.value) ?? group.notes[0]?.note_id;
  for (const note of group.notes) {
    if (checked && note.note_id !== keeper) {
      next.add(note.note_id);
    } else {
      next.delete(note.note_id);
    }
  }
  return { checked: next, keepers: selection.keepers };
}

export function setAllChecked(
  selection: DuplicateSelection,
  scan: DuplicateScanOut,
  checked: boolean,
): DuplicateSelection {
  if (!checked) {
    return { checked: new Set(), keepers: selection.keepers };
  }
  const next = new Set<string>();
  for (const group of scan.groups) {
    const keeper = selection.keepers.get(group.value) ?? group.notes[0]?.note_id;
    for (const note of group.notes) {
      if (note.note_id !== keeper) {
        next.add(note.note_id);
      }
    }
  }
  return { checked: next, keepers: selection.keepers };
}

/** Checkbox state for a group: all, some, or none of its non-keepers. */
export function groupCheckState(
  selection: DuplicateSelection,
  group: DuplicateGroupOut,
): "all" | "some" | "none" {
  const keeper = selection.keepers.get(group.value) ?? group.notes[0]?.note_id;
  let total = 0;
  let checked = 0;
  for (const note of group.notes) {
    if (note.note_id === keeper) {
      continue;
    }
    total += 1;
    if (selection.checked.has(note.note_id)) {
      checked += 1;
    }
  }
  if (total === 0 || checked === 0) {
    return "none";
  }
  return checked === total ? "all" : "some";
}
