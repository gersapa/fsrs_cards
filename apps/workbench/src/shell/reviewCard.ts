/**
 * The card shape shared by Review, Quick Find, and the trail store.
 *
 * These live in the shell so the shell-owned Quick Find overlay can render and
 * compare the same card without importing a panel module.
 */

import type {
  ReviewStreamItemOut,
  SessionCardContentOut,
  SessionItemOut,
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
  importanceTier: "a" | "b" | "c";
  importanceValue: number;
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
    importanceTier: item.importance_tier,
    importanceValue: item.importance_value,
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
    importanceTier: item.importance_tier,
    importanceValue: item.importance_value,
    content: item.content,
    itemId: null,
    originalDue: null,
  };
}

/** The control follows the card's correct set, not the note type's permission. */
export function selectionModeFor(
  content: Pick<SessionCardContentOut, "multiple_correct_answers">,
): "single" | "multiple" {
  return content.multiple_correct_answers ? "multiple" : "single";
}
