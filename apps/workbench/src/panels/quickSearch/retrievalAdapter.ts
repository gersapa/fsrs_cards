import type { FsrsCardsClient } from "@fsrs-cards/api-client";

import type { SemanticHit } from "./quickSearchResults";

/**
 * Structural adapter around the in-progress retrieval client methods.
 *
 * The retrieval slice is shared worktree code. Keeping the calls behind this
 * interface lets the Quick Search panel compile and degrade to card-only search
 * if the methods are absent or change.
 */
export interface RetrievalStatusLite {
  available: boolean;
  indexed: number;
  total: number;
  coverage: number;
  stale: boolean;
}

export interface RetrievalIndexLite {
  processed: number;
  indexed: number;
  total: number;
  remaining: number;
}

export interface SemanticSearchLite {
  items: SemanticHit[];
  /** Ranked notes matching the query before the limit is applied. */
  matched: number;
}

interface RetrievalClient {
  getRetrievalStatus?: () => Promise<{
    available: boolean;
    indexed: number;
    total: number;
    coverage: number;
    stale?: boolean;
  }>;
  searchRetrieval?: (
    body: {
      query?: string;
      filter?: string;
      limit?: number;
      min_score?: number;
    },
    options?: { signal?: AbortSignal },
  ) => Promise<{ items: SemanticHit[]; matched?: number }>;
  indexRetrievalBatch?: (limit?: number) => Promise<RetrievalIndexLite>;
}

function retrievalClient(client: FsrsCardsClient): RetrievalClient | null {
  const candidate = client as unknown as RetrievalClient;
  return typeof candidate.getRetrievalStatus === "function" ? candidate : null;
}

export async function getRetrievalStatusLite(
  client: FsrsCardsClient,
): Promise<RetrievalStatusLite | null> {
  const candidate = retrievalClient(client);
  if (!candidate?.getRetrievalStatus) {
    return null;
  }
  try {
    const status = await candidate.getRetrievalStatus();
    return {
      available: status.available === true,
      indexed: Number(status.indexed) || 0,
      total: Number(status.total) || 0,
      coverage: Number(status.coverage) || 0,
      stale: status.stale === true,
    };
  } catch {
    return null;
  }
}

export async function searchSemantic(
  client: FsrsCardsClient,
  query: string,
  limit: number,
  options: {
    filter?: string;
    minScore?: number;
    signal?: AbortSignal;
  } = {},
): Promise<SemanticSearchLite | null> {
  const candidate = retrievalClient(client);
  if (!candidate?.searchRetrieval) {
    return null;
  }
  try {
    const result = await candidate.searchRetrieval(
      {
        query,
        filter: options.filter ?? "",
        limit,
        ...(options.minScore !== undefined && options.minScore > 0
          ? { min_score: options.minScore }
          : {}),
      },
      { signal: options.signal },
    );
    return {
      items: result.items,
      matched:
        typeof result.matched === "number"
          ? result.matched
          : result.items.length,
    };
  } catch (caught) {
    if (options.signal?.aborted) {
      throw caught;
    }
    return null;
  }
}

export async function indexSemanticBatch(
  client: FsrsCardsClient,
  limit = 100,
): Promise<RetrievalIndexLite | null> {
  const candidate = retrievalClient(client);
  if (!candidate?.indexRetrievalBatch) {
    return null;
  }
  try {
    return await candidate.indexRetrievalBatch(limit);
  } catch {
    return null;
  }
}
