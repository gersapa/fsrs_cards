/**
 * Deck-tree expansion state, remembered in this browser profile.
 *
 * DeckTree unmounts when the user switches activity, so the open/collapsed state
 * of each deck must live outside the component. Missing deck ids are pruned when
 * the deck list reloads.
 */

import { profileStorage } from "./profileStorage";

export const DECK_EXPANSION_STORAGE = "fsrs-cards.deck-tree.expanded.v1";

export function loadExpandedDecks(): Set<string> {
  try {
    const raw = profileStorage()?.getItem(DECK_EXPANSION_STORAGE);
    if (!raw) {
      return new Set();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return new Set();
    }
    return new Set(
      parsed.filter((value): value is string => typeof value === "string"),
    );
  } catch {
    return new Set();
  }
}

export function saveExpandedDecks(expanded: Iterable<string>): void {
  try {
    profileStorage()?.setItem(
      DECK_EXPANSION_STORAGE,
      JSON.stringify([...expanded]),
    );
  } catch {
    // Storage can be unavailable; expansion still works for this mount.
  }
}

export function reconcileExpandedDecks(
  expanded: Set<string>,
  existingIds: ReadonlySet<string>,
): Set<string> {
  const next = new Set([...expanded].filter((id) => existingIds.has(id)));
  return next.size === expanded.size ? expanded : next;
}
