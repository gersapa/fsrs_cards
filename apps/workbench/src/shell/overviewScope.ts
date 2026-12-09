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
/** The scope to restore after a Review return re-scoped the Overview. */
let previousScope: OverviewScope | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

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

/** The scope a Review return replaced, or null when there is nothing to restore. */
export function getPreviousOverviewScope(): OverviewScope | null {
  return previousScope;
}

/** The deck scope, for callers that only need the Add-note context. */
export function getOverviewDeck(): string | null {
  return currentScope.deckId;
}

/**
 * Set the scope. A Review return passes `rememberPrevious` so the Overview can
 * offer one-step Back; every other caller clears the memory. A no-op scope
 * change leaves the memory untouched, so a focus-only emit cannot erase it.
 */
export function setOverviewScope(
  scope: OverviewScope,
  options: { rememberPrevious?: boolean } = {},
): void {
  if (sameScope(currentScope, scope)) {
    return;
  }
  previousScope = options.rememberPrevious ? { ...currentScope } : null;
  currentScope = { ...scope };
  notify();
}

/** Return to the scope the last Review return replaced, if one is remembered. */
export function restoreOverviewScope(): void {
  const previous = previousScope;
  if (previous === null) {
    return;
  }
  previousScope = null;
  if (sameScope(currentScope, previous)) {
    // Nothing to change, but the Back affordance must disappear.
    notify();
    return;
  }
  currentScope = { ...previous };
  notify();
}

export function resetOverviewScope(): void {
  previousScope = null;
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
  const known = new Set(deckIds);
  // A remembered scope whose deck was deleted cannot be restored.
  if (previousScope?.deckId != null && !known.has(previousScope.deckId)) {
    previousScope = null;
  }
  const deckId = currentScope.deckId;
  if (deckId === null) {
    return;
  }
  if (known.has(deckId)) {
    return;
  }
  previousScope = null;
  setOverviewScope(ALL_DECKS_SCOPE);
}

export function subscribeOverviewScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
