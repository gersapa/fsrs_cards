/**
 * Graded-card trail kept outside the Review pane.
 *
 * Opening the Notes editor replaces the Review pane in the layout, so the pane
 * remounts when the editor closes. Keeping the snapshots here makes that round
 * trip land back on the same comparison trail instead of an empty one.
 *
 * The store lives for the app run: a reload or profile switch starts empty.
 * Entries are keyed by Review panel id, so a reopened Review pane (a new
 * instance) starts clean, and the shell can drop a pane's trail when the pane
 * is really closed.
 *
 * Quick Find appends from the shell. Every write replaces the stored array so
 * a subscriber can hold the snapshot reference and `useSyncExternalStore` (or
 * a plain subscription) compares cheaply.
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
const trails = new Map<string, TrailRecord>();
const listeners = new Map<string, Set<() => void>>();

function notify(panelId: string): void {
  for (const listener of listeners.get(panelId) ?? []) {
    listener();
  }
}

/** A stable snapshot reference for subscription-based readers. */
export function getReviewTrailSnapshot(
  panelId: string,
): readonly ReviewHistoryEntry[] {
  return trails.get(panelId)?.entries ?? EMPTY_TRAIL;
}

/** Legacy copy read used by tests and non-subscribing callers. */
export function readReviewTrail(panelId: string): ReviewHistoryEntry[] {
  return [...getReviewTrailSnapshot(panelId)];
}

export function writeReviewTrail(
  panelId: string,
  trail: readonly ReviewHistoryEntry[],
): void {
  if (trail.length === 0) {
    if (trails.delete(panelId)) {
      notify(panelId);
    }
    return;
  }
  const previous = trails.get(panelId);
  trails.set(panelId, {
    entries: Object.freeze([...trail]),
    version: (previous?.version ?? 0) + 1,
  });
  notify(panelId);
}

/** Append one graded entry, deduplicated by id and capped oldest-first. */
export function appendReviewTrail(
  panelId: string,
  entry: ReviewHistoryEntry,
): void {
  const current = getReviewTrailSnapshot(panelId);
  if (current.some((existing) => existing.id === entry.id)) {
    return;
  }
  const next = pushHistoryEntry(current, entry, PEEK_HISTORY_LIMIT);
  writeReviewTrail(panelId, next);
}

export function subscribeReviewTrail(
  panelId: string,
  listener: () => void,
): () => void {
  const set = listeners.get(panelId) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(panelId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) {
      listeners.delete(panelId);
    }
  };
}

export function clearReviewTrail(panelId: string): void {
  if (trails.delete(panelId)) {
    notify(panelId);
  }
}

/** Test helper: forget every stored trail and notify open subscribers. */
export function resetReviewTrails(): void {
  const panelIds = new Set([...trails.keys(), ...listeners.keys()]);
  trails.clear();
  for (const panelId of panelIds) {
    notify(panelId);
  }
}
