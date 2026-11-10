import type { FsrsCardsClient } from "@fsrs-cards/api-client";

import { deckDisplayPath } from "./deckPath";

/** Deck id → display path, used when a session's scope names decks. */
export async function loadDeckLabels(
  client: Pick<FsrsCardsClient, "listDecks">,
): Promise<Map<string, string>> {
  try {
    const decks = await client.listDecks();
    const byId = new Map(decks.map((deck) => [deck.deck_id, deck]));
    return new Map(
      decks.map((deck) => [deck.deck_id, deckDisplayPath(deck, byId)]),
    );
  } catch {
    // The caller still shows the rest of the session row without deck names.
    return new Map();
  }
}
