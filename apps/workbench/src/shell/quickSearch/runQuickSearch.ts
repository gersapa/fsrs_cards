/**
 * The search path shared by the docked Quick Search panel and Quick Find.
 *
 * Both surfaces run the same grammar and semantic queries; only their chrome
 * differs. Keeping the query here means a change to ranking, limits, or the
 * semantic fallback lands in both places at once.
 */

import type { FsrsCardsClient, NoteTypeOut } from "@fsrs-cards/api-client";

import {
  browserRowToResult,
  semanticHitToResult,
  type QuickResult,
} from "./quickSearchResults";
import { searchSemantic } from "./retrievalAdapter";

export interface QuickSearchRunRequest {
  client: FsrsCardsClient;
  /** The grammar (keyword) query; may be empty when a meaning query is set. */
  keyword: string;
  /** The semantic (meaning) query; may be empty. */
  meaning: string;
  /** Maximum rows to return. */
  limit: number;
  matchCase: boolean;
  /** Minimum semantic similarity as a fraction (0..1). */
  minSimilarity: number;
  /** Note-type metadata for semantic display fields. */
  noteTypes: Map<string, NoteTypeOut>;
  signal: AbortSignal;
}

export type QuickSearchOutcome =
  | {
      kind: "results";
      results: QuickResult[];
      /** Every match before the row limit is applied. */
      matched: number;
    }
  | { kind: "semantic-unavailable" };

/**
 * Run one quick search. Throws on request errors; a missing semantic backend is
 * reported as `semantic-unavailable` so each surface can show its own notice.
 */
export async function runQuickSearch(
  request: QuickSearchRunRequest,
): Promise<QuickSearchOutcome> {
  if (request.meaning !== "") {
    const found = await searchSemantic(
      request.client,
      request.meaning,
      request.limit,
      {
        filter: request.keyword,
        minScore: request.minSimilarity,
        signal: request.signal,
      },
    );
    if (found === null) {
      return { kind: "semantic-unavailable" };
    }
    const results = found.items
      .map((hit, index) =>
        semanticHitToResult(hit, request.noteTypes, index + 1),
      )
      .slice(0, request.limit);
    return { kind: "results", results, matched: found.matched };
  }

  const page = await request.client.searchBrowserCards({
    query: request.keyword,
    sort: "sort_field",
    direction: "asc",
    limit: request.limit,
    offset: 0,
    caseSensitive: request.matchCase,
    signal: request.signal,
  });
  return {
    kind: "results",
    results: page.items.slice(0, request.limit).map(browserRowToResult),
    matched: page.total,
  };
}
