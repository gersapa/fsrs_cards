/**
 * The deck currently shown by the Overview panel.
 *
 * Clicking a deck asks the shell to focus the Overview panel and sets
 * this scope. The panel reads the current value on mount, so the order of panel
 * creation and event delivery does not matter. `null` means the whole
 * collection ("All Decks").
 */

let currentDeckId: string | null = null;
const listeners = new Set<() => void>();

export function getOverviewDeck(): string | null {
  return currentDeckId;
}

export function setOverviewDeck(deckId: string | null): void {
  if (currentDeckId === deckId) {
    return;
  }
  currentDeckId = deckId;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeOverviewDeck(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
