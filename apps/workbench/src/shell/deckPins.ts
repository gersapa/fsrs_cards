/**
 * Pinned decks, remembered in this browser profile.
 *
 * Pins are explicit: a user pins a deck from the deck tree's ⋯ menu. The
 * sidebar's Pinned section shows them in pin order and owns its own
 * collapsed/expanded state, so this module only stores the ordered deck ids.
 * Missing deck ids are pruned when the deck list reloads, the way expanded
 * decks are.
 */

import { profileStorage } from "./profileStorage";

export const DECK_PINS_STORAGE = "fsrs-cards.deck-pins.v1";

export interface DeckPins {
  /** Deck ids in the order the user pinned them. */
  deckIds: string[];
}

export const DEFAULT_DECK_PINS: DeckPins = {
  deckIds: [],
};

function readIds(record: Record<string, unknown>): string[] {
  const ids = Array.isArray(record.deckIds)
    ? record.deckIds.filter(
        (value): value is string =>
          typeof value === "string" && value.length > 0,
      )
    : [];
  // De-duplicate while keeping the pin order.
  return [...new Set(ids)];
}

export function loadDeckPins(): DeckPins {
  try {
    const raw = profileStorage()?.getItem(DECK_PINS_STORAGE);
    if (!raw) {
      return { deckIds: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { deckIds: [] };
    }
    // Older versions also stored a section state; it is ignored now that the
    // sidebar stack owns collapsed state.
    return { deckIds: readIds(parsed as Record<string, unknown>) };
  } catch {
    return { deckIds: [] };
  }
}

export function saveDeckPins(pins: DeckPins): void {
  try {
    profileStorage()?.setItem(DECK_PINS_STORAGE, JSON.stringify(pins));
  } catch {
    // Storage can be unavailable; pins still work for this mount.
  }
}

/** Drop pins for decks that no longer exist. */
export function reconcileDeckPins(
  pins: DeckPins,
  existingIds: ReadonlySet<string>,
): DeckPins {
  const deckIds = pins.deckIds.filter((id) => existingIds.has(id));
  return deckIds.length === pins.deckIds.length ? pins : { deckIds };
}

/** Pin a deck at the end of the list, or unpin it. */
export function toggleDeckPin(pins: DeckPins, deckId: string): DeckPins {
  const nextIds = pins.deckIds.includes(deckId)
    ? pins.deckIds.filter((id) => id !== deckId)
    : [...pins.deckIds, deckId];
  return { deckIds: nextIds };
}
