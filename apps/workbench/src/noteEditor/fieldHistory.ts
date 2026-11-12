/**
 * A bounded undo/redo stack for the note editor's field text.
 *
 * Typing is coalesced into short runs so one undo removes a burst of typing
 * rather than one character. Toolbar edits pass `boundary` to start a new step;
 * a pause longer than the run window also starts one. Snapshots are stored by
 * reference: every field update replaces the map, so earlier maps are never
 * mutated.
 */

export const FIELD_HISTORY_LIMIT = 100;
export const FIELD_TYPING_RUN_MS = 700;

export type FieldValues = Record<string, string>;

export interface RestorePoint {
  field: string;
  caret: number;
}

export function commonPrefixLength(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  let index = 0;
  while (index < limit && left[index] === right[index]) {
    index += 1;
  }
  return index;
}

/**
 * The field and caret to focus after restoring a snapshot. When one value is a
 * prefix of the other (undoing/redoing typing), the caret lands at the end;
 * otherwise it lands at the first difference.
 */
export function restorePointFor(
  current: FieldValues,
  restored: FieldValues,
  preferredField: string | null,
): RestorePoint | null {
  const keys = new Set([...Object.keys(current), ...Object.keys(restored)]);
  const changed: string[] = [];
  for (const key of keys) {
    if ((current[key] ?? "") !== (restored[key] ?? "")) {
      changed.push(key);
    }
  }
  if (changed.length === 0) {
    return null;
  }
  const field =
    preferredField !== null && changed.includes(preferredField)
      ? preferredField
      : changed[0]!;
  const before = current[field] ?? "";
  const after = restored[field] ?? "";
  const prefix = commonPrefixLength(before, after);
  const caret =
    prefix === Math.min(before.length, after.length) ? after.length : prefix;
  return {
    field,
    caret: Math.max(0, Math.min(caret, after.length)),
  };
}

export class FieldHistory {
  private past: FieldValues[] = [];
  private future: FieldValues[] = [];
  private lastRecordedAt = 0;

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  reset(): void {
    this.past = [];
    this.future = [];
    this.lastRecordedAt = 0;
  }

  /** End the current typing run, e.g. when focus moves to another field. */
  breakRun(): void {
    this.lastRecordedAt = 0;
  }

  /**
   * Record the fields as they were before an edit. A new edit always clears
   * the redo branch; only its snapshot is coalesced.
   */
  record(previous: FieldValues, now: number, boundary = false): void {
    const newRun =
      this.past.length === 0 ||
      boundary ||
      now - this.lastRecordedAt > FIELD_TYPING_RUN_MS;
    this.future = [];
    if (newRun) {
      this.past.push(previous);
      if (this.past.length > FIELD_HISTORY_LIMIT) {
        this.past.shift();
      }
    }
    // A toolbar edit also closes the run: typing immediately afterward must be
    // its own undo step, not part of the formatting/link insertion.
    this.lastRecordedAt = boundary ? 0 : now;
  }

  undo(current: FieldValues): FieldValues | null {
    const previous = this.past.pop();
    if (previous === undefined) {
      return null;
    }
    this.future.push(current);
    // The next edit must start a fresh run, not join the one just undone.
    this.lastRecordedAt = 0;
    return previous;
  }

  redo(current: FieldValues): FieldValues | null {
    const next = this.future.pop();
    if (next === undefined) {
      return null;
    }
    this.past.push(current);
    this.lastRecordedAt = 0;
    return next;
  }
}
