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

export interface AdHocReviewModeInfo {
  mode: AdHocReviewMode;
  label: string;
  hint: string;
  description: string;
}

/** The three modes in display order, shared by every Review menu. */
export const AD_HOC_REVIEW_MODE_INFOS: readonly AdHocReviewModeInfo[] = [
  {
    mode: "standard",
    label: "Standard",
    hint: "due cards",
    description: "Reviews the set's due cards within the normal daily limits.",
  },
  {
    mode: "forced",
    label: "Forced",
    hint: "no limits",
    description:
      "Adds all new and learning cards not reviewed today plus due and not-reviewed-today reviews, and bypasses the daily limits.",
  },
  {
    mode: "cram",
    label: "Cram (practice)",
    hint: "practice",
    description:
      "Reviews every active card in the set; only the first grade per card each study day changes the schedule.",
  },
];

/** A node-only queue scope: one grammar query, no current search or pin. */
export function adHocQueryScope(
  query: string,
  rsd: AdHocReviewScope["rsd"] = null,
): AdHocReviewScope {
  return {
    deck_ids: [],
    include_subdecks: false,
    tag: null,
    group_id: null,
    card_ids: [],
    include_new: true,
    query,
    rsd,
  };
}

/** A selection scope: explicit cards, optionally narrowed by the active RSD. */
export function adHocCardScope(
  cardIds: readonly string[],
  rsd: AdHocReviewScope["rsd"] = null,
): AdHocReviewScope {
  return {
    deck_ids: [],
    include_subdecks: false,
    tag: null,
    group_id: null,
    card_ids: [...cardIds],
    include_new: true,
    query: null,
    rsd,
  };
}

export function adHocReviewRequest(
  mode: AdHocReviewMode,
  label: string,
  scope: AdHocReviewScope,
): AdHocReviewRequest {
  return { mode, label, scope };
}

/**
 * Store the request for a Review panel that is not mounted yet, then emit it.
 * The caller keeps the literal `review.adHocRequested` emission so the static
 * no-session call-site test still sees it.
 */
export function startAdHocReview(
  request: AdHocReviewRequest,
  emit: (request: AdHocReviewRequest) => void,
): void {
  setPendingAdHocReview(request);
  emit(request);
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
