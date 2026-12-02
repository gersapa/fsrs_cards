/**
 * Pure selection model for the Find Duplicates dialog.
 *
 * One keeper per group. The most-reviewed note is the default keeper; ties
 * keep the oldest. Every note that is not a keeper is deleted.
 */

import type {
  DuplicateGroupOut,
  DuplicateNoteOut,
  DuplicateScanOut,
} from "@fsrs-cards/api-client";

export interface DuplicateSelection {
  /** Group value -> keeper note id. */
  readonly keepers: ReadonlyMap<string, string>;
}

function defaultKeeper(group: DuplicateGroupOut): string | null {
  let best: DuplicateNoteOut | undefined = group.notes[0];
  if (best === undefined) {
    return null;
  }
  for (const note of group.notes.slice(1)) {
    if (note.reps > best.reps) {
      best = note;
    }
  }
  return best.note_id;
}

export function defaultSelection(scan: DuplicateScanOut): DuplicateSelection {
  const keepers = new Map<string, string>();
  for (const group of scan.groups) {
    const keeper = defaultKeeper(group);
    if (keeper !== null) {
      keepers.set(group.value, keeper);
    }
  }
  return { keepers };
}

export function keeperId(
  selection: DuplicateSelection,
  group: DuplicateGroupOut,
): string | null {
  return selection.keepers.get(group.value) ?? group.notes[0]?.note_id ?? null;
}

export function setKeeper(
  selection: DuplicateSelection,
  group: DuplicateGroupOut,
  noteId: string,
): DuplicateSelection {
  const keepers = new Map(selection.keepers);
  keepers.set(group.value, noteId);
  return { keepers };
}

/** Every note that is not its group's keeper, in group order. */
export function notesToDelete(
  selection: DuplicateSelection,
  scan: DuplicateScanOut,
): string[] {
  const ids = new Set<string>();
  for (const group of scan.groups) {
    const keeper = keeperId(selection, group);
    for (const note of group.notes) {
      if (note.note_id !== keeper) {
        ids.add(note.note_id);
      }
    }
  }
  return [...ids];
}

/**
 * The strict most-reviewed note, for the badge. A tie or an all-zero group
 * returns null; the keeper rule still picks the oldest on a tie.
 */
export function mostStudiedNoteId(group: DuplicateGroupOut): string | null {
  let best: DuplicateNoteOut | null = null;
  for (const note of group.notes) {
    if (note.reps <= 0) {
      continue;
    }
    if (best === null || note.reps > best.reps) {
      best = note;
    }
  }
  if (best === null) {
    return null;
  }
  const tied = group.notes.some(
    (note) => note.note_id !== best.note_id && note.reps === best.reps,
  );
  return tied ? null : best.note_id;
}
