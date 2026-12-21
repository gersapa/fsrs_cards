/**
 * Debounced search state for Quick Find.
 *
 * The docked Quick Search panel and this hook share `runQuickSearch`; the hook
 * owns only the debounce, the abort, and the stale-generation guard.
 */

import type { FsrsCardsClient, NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { QUICK_SEARCH_DELAY_MS } from "../searchTiming";
import { runQuickSearch } from "../quickSearch/runQuickSearch";
import type { QuickResult } from "../quickSearch/quickSearchResults";

export interface UseQuickFindSearchOptions {
  client: FsrsCardsClient;
  keyword: string;
  meaning: string;
  matchCase: boolean;
  minSimilarity: number;
  limit?: number;
  /** Bump to re-run the same query after a mutation such as a deletion. */
  refreshToken?: number;
}

export interface QuickFindSearchState {
  results: QuickResult[];
  matched: number | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  noteTypes: Map<string, NoteTypeOut>;
}

const DEFAULT_LIMIT = 20;

export function useQuickFindSearch(
  options: UseQuickFindSearchOptions,
): QuickFindSearchState {
  const { client, keyword, meaning, matchCase, minSimilarity } = options;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const refreshToken = options.refreshToken ?? 0;
  const generationRef = useRef(0);
  const noteTypesRef = useRef<Map<string, NoteTypeOut>>(new Map());
  const [noteTypes, setNoteTypes] = useState<Map<string, NoteTypeOut>>(
    new Map(),
  );
  const [results, setResults] = useState<QuickResult[]>([]);
  const [matched, setMatched] = useState<number | null>(null);
  const [status, setStatus] = useState<QuickFindSearchState["status"]>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void client
      .listNoteTypes()
      .then((list) => {
        if (cancelled) {
          return;
        }
        const map = new Map(list.map((type) => [type.key, type]));
        noteTypesRef.current = map;
        setNoteTypes(map);
      })
      .catch(() => {
        // Semantic search degrades to its generic field order without this.
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    const controller = new AbortController();
    const generation = ++generationRef.current;
    const trimmedKeyword = keyword.trim();
    const trimmedMeaning = meaning.trim();
    if (trimmedKeyword === "" && trimmedMeaning === "") {
      setResults([]);
      setMatched(null);
      setStatus("idle");
      setError(null);
      return () => controller.abort();
    }
    const timer = window.setTimeout(() => {
      setStatus("loading");
      setError(null);
      void runQuickSearch({
        client,
        keyword: trimmedKeyword,
        meaning: trimmedMeaning,
        limit,
        matchCase,
        minSimilarity,
        noteTypes: noteTypesRef.current,
        signal: controller.signal,
      })
        .then((outcome) => {
          if (generation !== generationRef.current || controller.signal.aborted) {
            return;
          }
          if (outcome.kind === "semantic-unavailable") {
            setResults([]);
            setMatched(null);
            setStatus("error");
            setError("Semantic search is unavailable right now.");
            return;
          }
          setResults(outcome.results);
          setMatched(outcome.matched);
          setStatus("ready");
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted || generation !== generationRef.current) {
            return;
          }
          setResults([]);
          setMatched(null);
          setStatus("error");
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not run the quick search.",
          );
        });
    }, QUICK_SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [client, keyword, limit, matchCase, meaning, minSimilarity, refreshToken]);

  return { results, matched, status, error, noteTypes };
}
