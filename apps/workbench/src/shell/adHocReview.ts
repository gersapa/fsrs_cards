/**
 * Ad-hoc review requests (ADR 0204).
 *
 * Standard and Forced review a scope without creating a session. Cram also
 * loads the scope without a session but keeps its queue locally, because
 * practice-only grades do not change server state.
 */

import type { ReviewQueueRequest, ReviewStreamOut } from "@fsrs-cards/api-client";

export type AdHocReviewMode = "standard" | "forced" | "cram";

export type AdHocReviewScope = NonNullable<ReviewQueueRequest["scope"]>;

export interface AdHocReviewRequest {
  mode: AdHocReviewMode;
  label: string;
  scope: AdHocReviewScope;
}

export function reviewQueueBody(
  request: AdHocReviewRequest,
): ReviewQueueRequest {
  return { mode: request.mode, scope: request.scope };
}

// The request outlives the event when Review is not mounted yet: the shell
// focuses Review, and the panel takes the pending request on mount.
let pendingAdHocReview: AdHocReviewRequest | null = null;

export function setPendingAdHocReview(request: AdHocReviewRequest): void {
  pendingAdHocReview = request;
}

export function takePendingAdHocReview(): AdHocReviewRequest | null {
  const request = pendingAdHocReview;
  pendingAdHocReview = null;
  return request;
}

export function clearPendingAdHocReview(): void {
  pendingAdHocReview = null;
}

/** Which source the Review panel should render. */
export function reviewLoadSource(
  adHoc: AdHocReviewRequest | null,
  hasActiveSession: boolean,
): "adHoc" | "session" | "stream" {
  if (adHoc !== null) {
    return "adHoc";
  }
  return hasActiveSession ? "session" : "stream";
}

/** A Standard/Forced queue that empties returns to the running session. */
export function shouldReturnToSession(
  adHoc: AdHocReviewRequest | null,
  remaining: number,
  hadItems: boolean,
  hadSession: boolean,
): boolean {
  return (
    adHoc !== null &&
    adHoc.mode !== "cram" &&
    hadItems &&
    remaining === 0 &&
    hadSession
  );
}

function countsFor(items: ReviewStreamOut["items"]): ReviewStreamOut["counts"] {
  const counts = { learning: 0, review: 0, new: 0, total: items.length };
  for (const item of items) {
    if (item.category === "learning") {
      counts.learning += 1;
    } else if (item.category === "review") {
      counts.review += 1;
    } else if (item.category === "new") {
      counts.new += 1;
    }
  }
  return counts;
}

export function streamWithoutCard(
  queue: ReviewStreamOut,
  cardId: string,
): ReviewStreamOut {
  const items = queue.items.filter((item) => item.card_id !== cardId);
  return { ...queue, items, counts: countsFor(items) };
}

export function streamWithoutCards(
  queue: ReviewStreamOut,
  cardIds: ReadonlySet<string>,
): ReviewStreamOut {
  const items = queue.items.filter((item) => !cardIds.has(item.card_id));
  return { ...queue, items, counts: countsFor(items) };
}
