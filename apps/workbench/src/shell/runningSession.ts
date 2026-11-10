import {
  FsrsCardsApiError,
  type FsrsCardsClient,
  type SessionStateOut,
} from "@fsrs-cards/api-client";

import { deckDisplayPath } from "./deckPath";
import type { WorkbenchEventBus } from "./events";

/** Deck id → display path. Resolved only when a set is actually paused. */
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
    // The paused set is still usable without deck names.
    return new Map();
  }
}

/**
 * Study Now's zero-friction entry to another scope. The one-running-set rule
 * pauses the current set rather than abandoning it, so the requested stream or
 * filtered set can start; progress is preserved and Review offers Resume.
 */
export async function pauseRunningSet(
  client: FsrsCardsClient,
  events: WorkbenchEventBus,
): Promise<SessionStateOut | null> {
  const active = await client.getActiveSession();
  if (!active || active.session.status !== "active") {
    return null;
  }
  let paused: SessionStateOut;
  try {
    paused = await client.pauseSession(active.session.session_id);
  } catch (caught) {
    // The set ended between the read and the pause; nothing is running now.
    if (caught instanceof FsrsCardsApiError && caught.status === 409) {
      return null;
    }
    throw caught;
  }
  events.emit("session.paused", { sessionId: paused.session.session_id });
  return paused;
}
