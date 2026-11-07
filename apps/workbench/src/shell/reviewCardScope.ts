/**
 * The deck of the card the Review pane is currently showing.
 *
 * The activity bar's Add action reads this to prefill the Notes editor with the
 * same deck as the card in front of the user. `null` means no card is showing,
 * so the new note requires an explicit deck.
 */

let currentDeckId: string | null = null;

export function getReviewCardDeck(): string | null {
  return currentDeckId;
}

export function setReviewCardDeck(deckId: string | null): void {
  currentDeckId = deckId;
}
