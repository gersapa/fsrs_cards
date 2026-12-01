/**
 * The card the Review pane is currently showing.
 *
 * The activity bar's Add action reads the deck to prefill the Notes editor with
 * the same deck as the card in front of the user. `null` means no card is
 * showing, so the new note requires an explicit deck.
 *
 * The assistant reads the full subject on demand (`get_current_card`). The
 * Review panel publishes it only while its card is on screen, and the tool
 * snapshot is never stored on a chat turn.
 */

let currentDeckId: string | null = null;

export function getReviewCardDeck(): string | null {
  return currentDeckId;
}

export function setReviewCardDeck(deckId: string | null): void {
  currentDeckId = deckId;
}

export interface ReviewCardSubject {
  noteId: string;
  cardId: string;
  deckId: string | null;
  kind: string;
  label: string;
  question: string;
  answer: string;
  options: string[];
  answerRevealed: boolean;
}

let currentSubject: { owner: symbol; subject: ReviewCardSubject } | null = null;

export function getReviewCardSubject(): ReviewCardSubject | null {
  return currentSubject?.subject ?? null;
}

/** Publish the visible card; the owner token makes cleanup safe with two panes. */
export function setReviewCardSubject(
  owner: symbol,
  subject: ReviewCardSubject,
): void {
  currentSubject = { owner, subject };
}

/** Clear only this owner's subject, never another pane's. */
export function clearReviewCardSubject(owner: symbol): void {
  if (currentSubject?.owner === owner) {
    currentSubject = null;
  }
}

/** Test helper: forget the published subject. */
export function resetReviewCardSubject(): void {
  currentSubject = null;
}
