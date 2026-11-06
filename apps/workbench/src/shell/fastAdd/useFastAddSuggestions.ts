import {
  FsrsCardsApiError,
  type FsrsCardsClient,
  type RetrievalSuggestedDeckOut,
  type RetrievalSuggestedTagOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

export const SUGGESTION_DEBOUNCE_MS = 650;
export const SUGGESTION_MIN_DRAFT_CHARS = 8;
export const SUGGESTION_MIN_INDEXED = 5;
export const SUGGESTION_MIN_COVERAGE = 0.5;
// Tags are aggregated over the considered neighbours; a small window can hide a
// tag whose supporting notes rank just below it. The API ceiling is 100 and the
// response still returns only the strongest 7 tags and 3 decks.
export const SUGGESTION_NEIGHBOUR_LIMIT = 100;

export interface FastAddSuggestionState {
  tags: RetrievalSuggestedTagOut[];
  deckId: string | null;
  coverage: number;
  pending: boolean;
  /** The local model is missing; keep the UI silent for this session. */
  unavailable: boolean;
  /** The index is too thin for the suggestion to be meaningful. */
  suppressed: boolean;
  /** A non-latching request failure; shown as a muted diagnostic. */
  failed: boolean;
}

export const EMPTY_SUGGESTIONS: FastAddSuggestionState = {
  tags: [],
  deckId: null,
  coverage: 0,
  pending: false,
  unavailable: false,
  suppressed: false,
  failed: false,
};

export function draftTextLength(fields: Record<string, string>): number {
  return Object.values(fields).reduce(
    (total, value) => total + value.trim().length,
    0,
  );
}

/** A stable identity for one draft, used to ignore stale responses. */
export function suggestionSignature(
  noteType: string | null,
  fields: Record<string, string>,
): string {
  return JSON.stringify([
    noteType,
    Object.entries(fields).sort(([left], [right]) => left.localeCompare(right)),
  ]);
}

export function suggestionsAreUseful(indexed: number, coverage: number): boolean {
  return indexed >= SUGGESTION_MIN_INDEXED && coverage >= SUGGESTION_MIN_COVERAGE;
}

export function buildSuggestionRequest(
  noteType: string,
  fields: Record<string, string>,
) {
  return {
    note_type: noteType,
    fields,
    limit: SUGGESTION_NEIGHBOUR_LIMIT,
  };
}

interface Request {
  signature: string;
  noteType: string;
  fields: Record<string, string>;
}

/**
 * Debounced, single-flight semantic suggestions for the Fast Add draft.
 * A pending request never blocks saving; only the newest draft's answer is
 * applied, and a missing model silences the feature for the session.
 */
export function useFastAddSuggestions({
  client,
  open,
  noteType,
  fields,
}: {
  client: FsrsCardsClient;
  open: boolean;
  noteType: string | null;
  fields: Record<string, string>;
}): FastAddSuggestionState {
  const [state, setState] = useState<FastAddSuggestionState>(EMPTY_SUGGESTIONS);
  const unavailableRef = useRef(false);
  const inFlightRef = useRef(false);
  const queuedRef = useRef<Request | null>(null);
  const mountedRef = useRef(true);
  const latestRef = useRef<Request | null>(null);

  const signature = suggestionSignature(noteType, fields);
  const enoughText = draftTextLength(fields) >= SUGGESTION_MIN_DRAFT_CHARS;
  latestRef.current =
    open && noteType && enoughText ? { signature, noteType, fields } : null;

  useEffect(() => {
    // StrictMode mounts, cleans up, and remounts in development. Re-arm the
    // flag on mount so a response is not mistaken for a late one.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (request: Request) => {
      if (unavailableRef.current) {
        return;
      }
      if (inFlightRef.current) {
        queuedRef.current = request;
        return;
      }
      inFlightRef.current = true;
      setState((current) => ({ ...current, pending: true }));
      try {
        const result = await client.suggestRetrieval(
          buildSuggestionRequest(request.noteType, request.fields),
        );
        if (!mountedRef.current || latestRef.current?.signature !== request.signature) {
          return;
        }
        const useful = suggestionsAreUseful(result.indexed, result.coverage);
        setState({
          tags: useful ? result.tags : [],
          deckId: useful ? (result.decks[0]?.deck_id ?? null) : null,
          coverage: result.coverage,
          pending: false,
          unavailable: false,
          suppressed: !useful,
          failed: false,
        });
      } catch (error) {
        if (!mountedRef.current) {
          return;
        }
        if (error instanceof FsrsCardsApiError && error.status === 503) {
          unavailableRef.current = true;
          setState((current) => ({
            ...current,
            tags: [],
            deckId: null,
            pending: false,
            unavailable: true,
            failed: false,
          }));
        } else {
          setState((current) => ({
            ...current,
            pending: false,
            failed: true,
          }));
        }
      } finally {
        inFlightRef.current = false;
        const queued = queuedRef.current;
        queuedRef.current = null;
        if (
          mountedRef.current &&
          queued &&
          latestRef.current?.signature === queued.signature
        ) {
          void run(queued);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    if (!open || !noteType || !enoughText || unavailableRef.current) {
      setState((current) =>
        current.tags.length === 0 &&
        current.deckId === null &&
        !current.pending
          ? current
          : {
              ...current,
              tags: [],
              deckId: null,
              pending: false,
              failed: false,
            },
      );
      return;
    }
    setState((current) => ({ ...current, pending: true }));
    const timer = setTimeout(() => {
      const request = latestRef.current;
      if (request) {
        void run(request);
      }
    }, SUGGESTION_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, noteType, enoughText, signature, run]);

  return state;
}
