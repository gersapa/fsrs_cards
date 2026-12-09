import type { FsrsCardsClient } from "@fsrs-cards/api-client";

import {
  adHocQueryScope,
  adHocReviewRequest,
  type AdHocReviewRequest,
} from "./adHocReview";
import { deckDisplayPath } from "./deckPath";
import { loadDeckLabels } from "./deckLabels";
import type { OverviewScope } from "./overviewScope";
import { readReferenceData } from "./referenceData";
import type { ReviewScope } from "./reviewScope";

/**
 * What Ctrl/Cmd+L starts when no repetition is on screen and no session runs.
 *
 * A query/tag Overview scope becomes an ad-hoc Standard review; a deck or
 * All decks scope becomes the sessionless stream. The caller resolves the deck
 * label first so the Review header and empty message name the deck.
 */
export type ReviewStartTarget =
  | { kind: "adHoc"; request: AdHocReviewRequest }
  | { kind: "stream"; scope: ReviewScope };

export function reviewStartTarget(
  scope: OverviewScope,
  deckLabel: string | null,
): ReviewStartTarget {
  if (scope.query) {
    return {
      kind: "adHoc",
      request: adHocReviewRequest(
        "standard",
        scope.label ?? "Filter",
        adHocQueryScope(scope.query),
      ),
    };
  }
  return {
    kind: "stream",
    scope: {
      deckId: scope.deckId,
      label: scope.deckId === null ? "All decks" : (deckLabel ?? "Deck"),
    },
  };
}

/** The display path for a deck scope, from the cached snapshot or a fresh read. */
export async function overviewDeckLabel(
  client: FsrsCardsClient,
  deckId: string | null,
): Promise<string | null> {
  if (deckId === null) {
    return null;
  }
  const snapshot = readReferenceData(client);
  if (snapshot) {
    const byId = new Map(snapshot.decks.map((deck) => [deck.deck_id, deck]));
    const deck = byId.get(deckId);
    if (deck) {
      return deckDisplayPath(deck, byId);
    }
  }
  const labels = await loadDeckLabels(client);
  return labels.get(deckId) ?? null;
}
