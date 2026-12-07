import type { DeckOut } from "@fsrs-cards/api-client";

import { deckPathLabel } from "./deckPath";

export interface DeckChoice {
  deckId: string;
  path: string;
  deck: DeckOut;
}

/** Deck choices in path order, with the full `Parent::Child` label. */
export function buildDeckChoices(decks: DeckOut[]): DeckChoice[] {
  const byId = new Map(decks.map((deck) => [deck.deck_id, deck]));
  return decks
    .map((deck) => ({
      deckId: deck.deck_id,
      path: deckPathLabel(deck, byId),
      deck,
    }))
    .sort((left, right) => left.path.localeCompare(right.path));
}

/** Case-insensitive filter over the full deck path. */
export function filterDeckChoices(
  choices: DeckChoice[],
  query: string,
): DeckChoice[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return choices;
  }
  return choices.filter((choice) => choice.path.toLowerCase().includes(needle));
}

/** Index to highlight on open; 0 when the preferred deck is absent. */
export function initialDeckIndex(
  choices: DeckChoice[],
  preferredId?: string | null,
): number {
  if (!preferredId) {
    return 0;
  }
  const index = choices.findIndex((choice) => choice.deckId === preferredId);
  return index >= 0 ? index : 0;
}

export function clampHighlight(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  return Math.min(Math.max(0, index), length - 1);
}

/**
 * Describe the deck(s) behind a selection. A single distinct deck is the
 * current deck; more than one is mixed, and the picker marks none.
 */
export function selectionDeckState(deckIds: Iterable<string>): {
  currentDeckId: string | null;
  mixed: boolean;
} {
  const distinct = new Set<string>();
  for (const deckId of deckIds) {
    if (deckId) {
      distinct.add(deckId);
    }
  }
  if (distinct.size === 0) {
    return { currentDeckId: null, mixed: false };
  }
  if (distinct.size === 1) {
    return { currentDeckId: [...distinct][0] ?? null, mixed: false };
  }
  return { currentDeckId: null, mixed: true };
}
