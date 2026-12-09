/**
 * Map a Review origin to the Overview scope that describes it.
 *
 * The Overview stats endpoint understands a deck (with its descendants) or one
 * browser search query. Origins it cannot express — an explicit card
 * selection, a saved group, a revision target, several decks, or a scope that
 * excludes new cards — return null: the shell still focuses the Overview, but
 * leaves its current scope alone and the session block carries the details.
 */

import type { SessionSummaryOut } from "@fsrs-cards/api-client";

import type { AdHocReviewRequest } from "./adHocReview";
import { ALL_DECKS_SCOPE, type OverviewScope } from "./overviewScope";
import type { ReviewScope } from "./reviewScope";
import { tagSearch } from "./searchSyntax";

export type ReviewReturnOrigin =
  | { source: "stream"; deckScope: ReviewScope }
  | { source: "adHoc"; adHoc: AdHocReviewRequest }
  | { source: "session"; session: SessionSummaryOut };

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function scopeForStream(deckScope: ReviewScope): OverviewScope {
  return deckScope.deckId
    ? { deckId: deckScope.deckId, query: "", label: null }
    : ALL_DECKS_SCOPE;
}

function scopeForSessionScope(
  scope: Record<string, unknown>,
  label: string | null,
): OverviewScope | null {
  const cardIds = stringList(scope.card_ids);
  const deckIds = stringList(scope.deck_ids);
  const groupId = nonEmptyString(scope.group_id);
  const query = nonEmptyString(scope.query);
  const tag = nonEmptyString(scope.tag);
  const rsd = scope.rsd;
  // The Overview cannot express these narrower scopes; focusing it without a
  // re-scope is safer than showing counts for a broader set.
  if (
    cardIds.length > 0 ||
    groupId !== null ||
    rsd !== null && rsd !== undefined ||
    scope.include_new === false ||
    deckIds.length > 1
  ) {
    return null;
  }
  const deckId = deckIds.length === 1 ? deckIds[0]! : null;
  if (query) {
    return {
      deckId,
      query,
      label:
        label ?? (query.startsWith("tag:") ? query : `Search: ${query}`),
    };
  }
  if (tag) {
    const tagQuery = tagSearch(tag);
    return { deckId, query: tagQuery, label: label ?? tagQuery };
  }
  if (deckId) {
    return { deckId, query: "", label: null };
  }
  return ALL_DECKS_SCOPE;
}

export function overviewScopeForReview(
  origin: ReviewReturnOrigin,
): OverviewScope | null {
  switch (origin.source) {
    case "stream":
      return scopeForStream(origin.deckScope);
    case "adHoc":
      return scopeForSessionScope(
        origin.adHoc.scope as Record<string, unknown>,
        origin.adHoc.label,
      );
    case "session":
      return scopeForSessionScope(origin.session.scope, null);
  }
}
