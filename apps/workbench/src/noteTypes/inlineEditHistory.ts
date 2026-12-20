/**
 * In-memory undo/redo history for inline edits in rendered Review and
 * Documents text (ADR 0274). The surface persists the restored value through
 * its normal update path; this module only tracks editable snapshots.
 */

export type InlineEditKind =
  | "type"
  | "backspace"
  | "delete"
  | "word"
  | "insert"
  | "format"
  | "replace";

export interface InlineEditEntry {
  kind: InlineEditKind;
  /** Raw field name touched in Review; omitted for a document body. */
  field?: string;
  /** Raw field/body value before and after the edit. */
  before: string;
  after: string;
  /** Rendered source content before and after, when available for undo display. */
  renderedBefore?: string;
  renderedAfter?: string;
  /** Caret offset in the rendered source before and after a caret edit. */
  caretBefore?: number;
  caretAfter?: number;
  timestamp: number;
}

export interface NewInlineEditEntry extends Omit<InlineEditEntry, "timestamp"> {
  timestamp?: number;
}

export interface InlineEditHistoryOptions {
  limit?: number;
  groupWindowMs?: number;
  now?: () => number;
}

function isGroupable(kind: InlineEditKind): boolean {
  return kind === "type" || kind === "backspace" || kind === "delete";
}

export class InlineEditHistory {
  private entries: InlineEditEntry[] = [];
  private index = 0;
  private readonly limit: number;
  private readonly groupWindowMs: number;
  private readonly now: () => number;

  constructor(options: InlineEditHistoryOptions = {}) {
    this.limit = Math.max(1, options.limit ?? 100);
    this.groupWindowMs = options.groupWindowMs ?? 500;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.entries.length;
  }

  get position(): number {
    return this.index;
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length;
  }

  push(input: NewInlineEditEntry): InlineEditEntry {
    const timestamp = input.timestamp ?? this.now();
    const entry: InlineEditEntry = { ...input, timestamp };
    // Any new edit discards the redo tail.
    if (this.index < this.entries.length) {
      this.entries = this.entries.slice(0, this.index);
    }
    const previous = this.entries[this.entries.length - 1];
    if (
      previous !== undefined &&
      isGroupable(entry.kind) &&
      previous.kind === entry.kind &&
      previous.field === entry.field &&
      previous.after === entry.before &&
      timestamp - previous.timestamp <= this.groupWindowMs
    ) {
      previous.after = entry.after;
      if (entry.renderedAfter !== undefined) {
        previous.renderedAfter = entry.renderedAfter;
      }
      if (entry.caretAfter !== undefined) {
        previous.caretAfter = entry.caretAfter;
      }
      previous.timestamp = timestamp;
      this.index = this.entries.length;
      return previous;
    }
    this.entries.push(entry);
    if (this.entries.length > this.limit) {
      this.entries.splice(0, this.entries.length - this.limit);
    }
    this.index = this.entries.length;
    return entry;
  }

  /** Step back one entry and return it; restore its `before` snapshot. */
  undo(): InlineEditEntry | null {
    if (this.index <= 0) {
      return null;
    }
    this.index -= 1;
    return this.entries[this.index] ?? null;
  }

  /** Step forward one entry and return it; restore its `after` snapshot. */
  redo(): InlineEditEntry | null {
    if (this.index >= this.entries.length) {
      return null;
    }
    const entry = this.entries[this.index] ?? null;
    if (entry !== null) {
      this.index += 1;
    }
    return entry;
  }

  clear(): void {
    this.entries = [];
    this.index = 0;
  }
}

/** Pure caret offset after deleting `[start, end)` from the rendered source. */
export function caretOffsetAfterDelete(
  caretOffset: number,
  start: number,
  end: number,
): number {
  const removed = end - start;
  if (caretOffset >= end) {
    return caretOffset - removed;
  }
  if (caretOffset <= start) {
    return caretOffset;
  }
  return start;
}
