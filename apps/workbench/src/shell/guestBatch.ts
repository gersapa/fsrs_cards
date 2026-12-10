/**
 * Guest review batch handoff from Quick Find to the target Review pane.
 *
 * Quick Find calls `startGuestBatch` AFTER the preflight is confirmed and
 * BEFORE closing, so the Review pane can take the Quick Find clock snapshot
 * while it is still open. The pane takes and clears the pending request when it
 * handles the request (or on mount when Review was not open yet).
 *
 * The pending store mirrors `shell/adHocReview.ts`: the request outlives the
 * event when Review is not mounted yet. The shell focuses Review, and the panel
 * takes the pending request on mount.
 */

import type { WorkbenchEventMap } from "./events";
import type { GuestBatchRequest } from "./guestReview";

type GuestBatchRequested = WorkbenchEventMap["review.guestBatchRequested"];

let pendingGuestBatch: GuestBatchRequest | null = null;

export function setPendingGuestBatch(request: GuestBatchRequest): void {
  // The caller keeps its array; the pending request owns a private copy.
  pendingGuestBatch = { ...request, cardIds: [...request.cardIds] };
}

export function takePendingGuestBatch(): GuestBatchRequest | null {
  const request = pendingGuestBatch;
  pendingGuestBatch = null;
  return request;
}

export function clearPendingGuestBatch(): void {
  pendingGuestBatch = null;
}

/** True while a handoff is waiting for Review to take it (no target pane). */
export function hasPendingGuestBatch(): boolean {
  return pendingGuestBatch !== null;
}

/**
 * Hand a guest batch to the target Review pane.
 *
 * Always store the pending request first. With no target panel, focus Review
 * and let it take the request on mount; otherwise dispatch the ID-only request
 * synchronously so the pane can start before Quick Find closes.
 */
export function startGuestBatch(
  request: GuestBatchRequest,
  targetPanelId: string | null,
  dispatch: (payload: GuestBatchRequested) => void,
  focusReview: () => void,
): void {
  setPendingGuestBatch(request);
  if (targetPanelId === null) {
    focusReview();
    return;
  }
  dispatch({
    panelId: targetPanelId,
    cardIds: [...request.cardIds],
    mode: request.mode,
    ...(request.label ? { label: request.label } : {}),
  });
}
