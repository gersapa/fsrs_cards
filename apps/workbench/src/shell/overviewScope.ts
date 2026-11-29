/**
 * The scope currently shown by the Overview panel.
 *
 * Clicking a deck or tag asks the shell to focus the Overview panel and sets
 * this scope. The panel reads the current value on mount, so the order of
 * panel creation and event delivery does not matter. An empty scope means the
 * whole collection ("All Decks"); a query scope (for example a tag) shows the
 * same summary and widgets filtered to that query.
 */

export interface OverviewScope {
  deckId: string | null;
  /** Browser search grammar; empty means no query filter. */
  query: string;
  /** Human label for a query scope (the tag path), or null. */
  label: string | null;
}

export const ALL_DECKS_SCOPE: OverviewScope = {
  deckId: null,
  query: "",
  label: null,
};

let currentScope: OverviewScope = ALL_DECKS_SCOPE;
const listeners = new Set<() => void>();

function sameScope(left: OverviewScope, right: OverviewScope): boolean {
  return (
    left.deckId === right.deckId &&
    left.query === right.query &&
    left.label === right.label
  );
}

export function getOverviewScope(): OverviewScope {
  return currentScope;
}

/** The deck scope, for callers that only need the Add-note context. */
export function getOverviewDeck(): string | null {
  return currentScope.deckId;
}

export function setOverviewScope(scope: OverviewScope): void {
  if (sameScope(currentScope, scope)) {
    return;
  }
  currentScope = { ...scope };
  for (const listener of listeners) {
    listener();
  }
}

export function resetOverviewScope(): void {
  setOverviewScope(ALL_DECKS_SCOPE);
}

/**
 * Drop a deck scope whose deck no longer exists.
 *
 * Deleting the deck that is currently scoped leaves the Overview pointing at a
 * missing ID, and its next refresh fails with "Deck not found". Call this
 * whenever the live deck list loads so the Overview falls back to All Decks.
 */
export function reconcileOverviewScope(deckIds: Iterable<string>): void {
  const deckId = currentScope.deckId;
  if (deckId === null) {
    return;
  }
  for (const known of deckIds) {
    if (known === deckId) {
      return;
    }
  }
  setOverviewScope(ALL_DECKS_SCOPE);
}

export function subscribeOverviewScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
