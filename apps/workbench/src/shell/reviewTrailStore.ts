/**
 * Graded-card trail kept outside the Review pane.
 *
 * Opening the Notes editor replaces the Review pane in the layout, so the pane
 * remounts when the editor closes. Keeping the snapshots here makes that round
 * trip land back on the same comparison trail instead of an empty one.
 *
 * This is ONE app-session trail shared by every Review pane and by Quick Find.
 * It is not per pane and not per run: it survives scope/deck changes, ad-hoc
 * review, session start/pause/end, Cram again, pane removal, and layout reset.
 * It clears only when the app reloads, the profile/library switches, or the
 * learner presses Clear history in the footer jump list.
 *
 * Every write replaces the stored array so a subscriber can hold the snapshot
 * reference and `useSyncExternalStore` (or a plain subscription) compares
 * cheaply.
 */

import {
  PEEK_HISTORY_LIMIT,
  pushHistoryEntry,
  type ReviewHistoryEntry,
} from "./reviewPeek";

interface TrailRecord {
  readonly entries: readonly ReviewHistoryEntry[];
  readonly version: number;
}

const EMPTY_TRAIL: readonly ReviewHistoryEntry[] = Object.freeze([]);

let record: TrailRecord = { entries: EMPTY_TRAIL, version: 0 };
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** A stable snapshot reference for subscription-based readers. */
export function getReviewTrailSnapshot(): readonly ReviewHistoryEntry[] {
  return record.entries;
}

/** Legacy copy read used by tests and non-subscribing callers. */
export function readReviewTrail(): ReviewHistoryEntry[] {
  return [...getReviewTrailSnapshot()];
}

export function writeReviewTrail(
  trail: readonly ReviewHistoryEntry[],
): void {
  if (trail.length === 0) {
    if (record.entries.length === 0) {
      return;
    }
    record = { entries: EMPTY_TRAIL, version: record.version + 1 };
    notify();
    return;
  }
  record = {
    entries: Object.freeze([...trail]),
    version: record.version + 1,
  };
  notify();
}

/** Append one graded entry, deduplicated by id and capped oldest-first. */
export function appendReviewTrail(entry: ReviewHistoryEntry): void {
  const current = getReviewTrailSnapshot();
  if (current.some((existing) => existing.id === entry.id)) {
    return;
  }
  const next = pushHistoryEntry(current, entry, PEEK_HISTORY_LIMIT);
  writeReviewTrail(next);
}

export function subscribeReviewTrail(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearReviewTrail(): void {
  if (record.entries.length === 0) {
    return;
  }
  record = { entries: EMPTY_TRAIL, version: record.version + 1 };
  notify();
}

/** Test helper: forget the shared trail and notify open subscribers. */
export function resetReviewTrails(): void {
  record = { entries: EMPTY_TRAIL, version: record.version + 1 };
  notify();
}
