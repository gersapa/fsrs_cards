import type {
  ReviewStreamItemOut,
  ReviewStreamOut,
  SessionCardContentOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

export interface ReviewCardView {
  cardId: string;
  presetId: string;
  state: number;
  due: string;
  reps: number;
  lapses: number;
  stability: number | null;
  difficulty: number | null;
  priority: number;
  content: SessionCardContentOut;
  itemId: string | null;
  originalDue: string | null;
}

export function fromSessionItem(item: SessionItemOut): ReviewCardView {
  return {
    cardId: item.card_id,
    presetId: item.preset_id,
    state: item.state,
    due: item.due,
    reps: item.reps,
    lapses: item.lapses,
    stability: item.stability,
    difficulty: item.difficulty,
    priority: item.priority,
    content: item.content,
    itemId: item.item_id,
    originalDue: item.original_due,
  };
}

export function fromStreamItem(item: ReviewStreamItemOut): ReviewCardView {
  return {
    cardId: item.card_id,
    presetId: item.preset_id,
    state: item.state,
    due: item.due,
    reps: item.reps,
    lapses: item.lapses,
    stability: item.stability,
    difficulty: item.difficulty,
    priority: item.priority,
    content: item.content,
    itemId: null,
    originalDue: null,
  };
}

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

export function describeStreamCounts(counts: ReviewStreamOut["counts"]): string {
  // "due" is what a study session can claim (learning + review). New cards are
  // listed separately by intent; ``total`` also counts them, so it is not due.
  const due = counts.learning + counts.review;
  return `${due} due · ${counts.learning} learning · ${counts.review} review · ${counts.new} new`;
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
