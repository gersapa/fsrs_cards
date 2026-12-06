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
 */

import type { ReviewHistoryEntry } from "./reviewPeekHistory";

const trails = new Map<string, ReviewHistoryEntry[]>();

export function readReviewTrail(panelId: string): ReviewHistoryEntry[] {
  return [...(trails.get(panelId) ?? [])];
}

export function writeReviewTrail(
  panelId: string,
  trail: readonly ReviewHistoryEntry[],
): void {
  if (trail.length === 0) {
    trails.delete(panelId);
    return;
  }
  trails.set(panelId, [...trail]);
}

export function clearReviewTrail(panelId: string): void {
  trails.delete(panelId);
}

/** Test helper: forget every stored trail. */
export function resetReviewTrails(): void {
  trails.clear();
}
