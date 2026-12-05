/**
 * A one-shot request for the Review pane to return to the card it was showing
 * instead of its pre-flight summary.
 *
 * The shell sets it when the Notes editor opened from Review closes. The pane
 * consumes it on mount (the editor replaced it) or on activation (the editor
 * lived in another window), so the round trip lands back on the same card.
 * Keyed by panel id so two Review panes cannot steal each other's request.
 */

const pending = new Set<string>();

export function requestReviewResume(panelId: string): void {
  pending.add(panelId);
}

export function takeReviewResume(panelId: string): boolean {
  return pending.delete(panelId);
}

/** Test helper: forget every pending request. */
export function resetReviewResume(): void {
  pending.clear();
}
