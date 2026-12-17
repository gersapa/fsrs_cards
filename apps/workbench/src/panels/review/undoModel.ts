/**
 * One-step undo bookkeeping for the reviewer.
 *
 * The panel holds at most one grade it can still undo. Starting a different
 * session retires it; a stream grade (no session) survives until it is undone or
 * replaced. The model is pure so the retirement rule is testable without the
 * panel.
 */

import type { SessionItemOut, ReviewStreamItemOut } from "@fsrs-cards/api-client";

export interface LastGrade {
  logId: string;
  cardId: string;
  rating: number;
  sessionId: string | null;
  /** True when the grade came from a guest batch, not the live queue. */
  guest?: boolean;
  /** The guest batch position the card was graded at, for undo reinsert. */
  guestIndex?: number;
  /** The guest card snapshot, reinserted when the batch is still open. */
  guestItem?: ReviewStreamItemOut;
}

export type RatingLabels = Readonly<Record<number, string>>;

/** The grade to keep after the session context changes. */
export function nextUndo(
  grade: LastGrade | null,
  activeSessionId: string | null,
): LastGrade | null {
  if (grade === null) {
    return null;
  }
  // A guest grade is sessionless by design; a session starting or ending while
  // the batch is open must not retire the undo the reviewer can still use.
  if (grade.guest) {
    return grade;
  }
  if (activeSessionId === null) {
    return grade;
  }
  return grade.sessionId === activeSessionId ? grade : null;
}

/** The menu hint: the rating that would be undone, or null when disabled. */
export function undoHint(
  grade: LastGrade | null,
  labels: RatingLabels,
): string | null {
  if (grade === null) {
    return null;
  }
  return labels[grade.rating] ?? null;
}

export interface PeekUndoEntry {
  id: string;
  card: { cardId: string };
  rating: number;
  source: string;
  guest?: boolean;
}

export interface PeekUndoTrailEntry {
  id: string;
  card: { cardId: string };
  source: string;
}

/**
 * The past-card menu hint. A trail entry is undoable only when it wrote a
 * review log (not Cram practice), did not come from the guest layer, and no
 * later trail grade for the same card supersedes it. The server still checks
 * the card's latest review, the card's after-state, and the session rules.
 */
export function peekUndoHint(
  entry: PeekUndoEntry | null,
  trail: readonly PeekUndoTrailEntry[],
  labels: RatingLabels,
): string | null {
  if (entry === null || entry.source === "cram" || entry.guest === true) {
    return null;
  }
  const index = trail.findIndex((item) => item.id === entry.id);
  if (index === -1) {
    return null;
  }
  const superseded = trail
    .slice(index + 1)
    .some(
      (item) =>
        item.card.cardId === entry.card.cardId && item.source !== "cram",
    );
  if (superseded) {
    return null;
  }
  return labels[entry.rating] ?? null;
}

/** The restored card to show, if the current queue still contains it. */
export function forcedItem<T extends SessionItemOut | ReviewStreamItemOut>(
  items: readonly T[] | null | undefined,
  cardId: string | null,
): T | null {
  if (!items || cardId === null) {
    return null;
  }
  return items.find((item) => item.card_id === cardId) ?? null;
}
