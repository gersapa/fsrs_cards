import type {
  ReviewStreamItemOut,
  ReviewStreamOut,
  SessionDeltaOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

export {
  type ReviewCardView,
  fromSessionItem,
  fromStreamItem,
  selectionModeFor,
} from "../../shell/reviewCard";

export function currentSessionItem(
  state: SessionStateOut | null,
): SessionItemOut | null {
  if (!state) {
    return null;
  }
  return (
    state.items.find((item) => item.item_id === state.next_item_id) ?? null
  );
}

/** Apply a post-grade delta to the locally held queue. */
export function patchSessionState(
  state: SessionStateOut,
  delta: SessionDeltaOut,
  gradedItemId: string | null,
): SessionStateOut {
  const nextId = delta.next_item?.item_id ?? null;
  const remaining = state.items.filter(
    (item) => item.item_id !== gradedItemId && item.item_id !== nextId,
  );
  return {
    session: delta.session,
    counts: delta.counts,
    items: delta.next_item ? [delta.next_item, ...remaining] : remaining,
    next_item_id: nextId,
  };
}

export function streamFirstItem(
  stream: ReviewStreamOut | null,
): ReviewStreamItemOut | null {
  return stream?.items[0] ?? null;
}

export function sessionDisplayKey(
  sessionId: string,
  item: SessionItemOut,
): string {
  return `session:${sessionId}:${item.card_id}`;
}

export function streamDisplayKey(item: ReviewStreamItemOut): string {
  return `stream:${item.card_id}:${item.state}:${item.reps}:${item.due}`;
}

export type StreamCountTone = "due" | "learning" | "review" | "new";

export interface StreamCountSegment {
  value: number;
  label: string;
  tone: StreamCountTone;
}

/**
 * The stream counts as colorable segments. "due" is what a study session can
 * claim (learning + review); new cards are listed separately by intent because
 * ``total`` also counts them, so new is never due.
 */
export function streamCountSegments(
  counts: ReviewStreamOut["counts"],
): StreamCountSegment[] {
  return [
    { value: counts.learning + counts.review, label: "due", tone: "due" },
    { value: counts.learning, label: "learning", tone: "learning" },
    { value: counts.review, label: "review", tone: "review" },
    { value: counts.new, label: "new", tone: "new" },
  ];
}

export function describeStreamCounts(counts: ReviewStreamOut["counts"]): string {
  return streamCountSegments(counts)
    .map((segment) => `${segment.value} ${segment.label}`)
    .join(" · ");
}

/**
 * Session progress is reported as what is still pending. Reviewed members
 * satisfied outside the set are dropped by reconciliation, so a completed
 * reviewed count is not progress toward completion.
 */
export function describeSessionCounts(
  counts: SessionStateOut["counts"],
): string {
  return `${counts.remaining} remaining · ${counts.reviewed} reviewed${
    counts.skipped ? ` · ${counts.skipped} dropped` : ""
  }`;
}
