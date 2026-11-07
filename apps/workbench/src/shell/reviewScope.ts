export interface ReviewScope {
  deckId: string | null;
  label: string;
}

const ALL_DECKS: ReviewScope = { deckId: null, label: "All decks" };

let current: ReviewScope = ALL_DECKS;

export function getReviewScope(): ReviewScope {
  return current;
}

export function setReviewScope(scope: ReviewScope): void {
  current = scope;
}

export function resetReviewScope(): void {
  current = ALL_DECKS;
}
