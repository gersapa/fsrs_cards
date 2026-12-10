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
