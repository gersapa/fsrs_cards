/**
 * Pinned decks and the state of the PINNED DECKS section, remembered in this
 * browser profile.
 *
 * Pins are explicit: a user pins a deck from the deck tree's ⋯ menu. DeckTree
 * unmounts when the user switches activity, so pins live outside the component.
 * Missing deck ids are pruned when the deck list reloads, the way expanded
 * decks are.
 */

export const DECK_PINS_STORAGE = "fsrs-cards.deck-pins.v1";

/** The compact state shows this many pins before the `more…` row. */
export const PINNED_COMPACT_LIMIT = 3;

/**
 * `collapsed` shows the title only, `compact` shows the first few pins plus a
 * `more…` row, and `full` shows every pin. Clicking the title cycles through
 * the three states, and the stored state is restored on reload.
 */
export type PinnedSectionState = "collapsed" | "compact" | "full";

export interface DeckPins {
  /** Deck ids in the order the user pinned them. */
  deckIds: string[];
  section: PinnedSectionState;
}

export const DEFAULT_DECK_PINS: DeckPins = {
  deckIds: [],
  section: "collapsed",
};

function isSectionState(value: unknown): value is PinnedSectionState {
  return value === "collapsed" || value === "compact" || value === "full";
}

export function loadDeckPins(): DeckPins {
  try {
    const raw = globalThis.localStorage?.getItem(DECK_PINS_STORAGE);
    if (!raw) {
      return { deckIds: [], section: "collapsed" };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { deckIds: [], section: "collapsed" };
    }
    const record = parsed as Record<string, unknown>;
    const ids = Array.isArray(record.deckIds)
      ? record.deckIds.filter(
          (value): value is string =>
            typeof value === "string" && value.length > 0,
        )
      : [];
    return {
      // De-duplicate while keeping the pin order.
      deckIds: [...new Set(ids)],
      section: isSectionState(record.section) ? record.section : "collapsed",
    };
  } catch {
    return { deckIds: [], section: "collapsed" };
  }
}

export function saveDeckPins(pins: DeckPins): void {
  try {
    globalThis.localStorage?.setItem(DECK_PINS_STORAGE, JSON.stringify(pins));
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
  return deckIds.length === pins.deckIds.length ? pins : { ...pins, deckIds };
}

/** Pin a deck at the end of the list, or unpin it. */
export function toggleDeckPin(pins: DeckPins, deckId: string): DeckPins {
  const nextIds = pins.deckIds.includes(deckId)
    ? pins.deckIds.filter((id) => id !== deckId)
    : [...pins.deckIds, deckId];
  return { ...pins, deckIds: nextIds };
}

/** collapsed → compact → full → collapsed. */
export function cyclePinnedSection(
  state: PinnedSectionState,
): PinnedSectionState {
  if (state === "collapsed") {
    return "compact";
  }
  return state === "compact" ? "full" : "collapsed";
}

/** The pinned rows the section shows in its current state. */
export function visiblePinnedDeckIds(pins: DeckPins): string[] {
  if (pins.section === "collapsed") {
    return [];
  }
  return pins.section === "compact"
    ? pins.deckIds.slice(0, PINNED_COMPACT_LIMIT)
    : pins.deckIds;
}
