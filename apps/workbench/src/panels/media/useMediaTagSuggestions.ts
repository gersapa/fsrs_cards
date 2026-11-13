import type {
  FsrsCardsClient,
  MediaTagSuggestionOut,
} from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

const OPEN_DELAY_MS = 250;

export interface MediaTagSuggestionOptions {
  enabled: boolean;
  limit: number;
  semantic: boolean;
  semanticMinScore: number;
  semanticLimit: number;
  noteLimit: number;
}

export interface MediaTagSuggestionState {
  items: MediaTagSuggestionOut[];
  pending: boolean;
}

const EMPTY: MediaTagSuggestionState = { items: [], pending: false };

/** Fetch suggestions once for the single image currently open in the tag dialog. */
export function useMediaTagSuggestions(
  client: FsrsCardsClient,
  mediaId: string | null,
  options: MediaTagSuggestionOptions,
): MediaTagSuggestionState {
  const [state, setState] = useState(EMPTY);
  const {
    enabled,
    limit,
    semantic,
    semanticMinScore,
    semanticLimit,
    noteLimit,
  } = options;

  useEffect(() => {
    if (!enabled || mediaId === null) {
      setState(EMPTY);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState({ items: [], pending: true });
    const timer = window.setTimeout(() => {
      client
        .suggestMediaTags(mediaId, {
          limit,
          semantic,
          semanticMinScore,
          semanticLimit,
          noteLimit,
          signal: controller.signal,
        })
        .then((result) => {
          if (active) {
            setState({ items: result.items, pending: false });
          }
        })
        .catch((caught: unknown) => {
          if (
            active &&
            !(caught instanceof DOMException && caught.name === "AbortError")
          ) {
            setState(EMPTY);
          }
        });
    }, OPEN_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    client,
    enabled,
    limit,
    mediaId,
    noteLimit,
    semantic,
    semanticLimit,
    semanticMinScore,
  ]);

  return state;
}
