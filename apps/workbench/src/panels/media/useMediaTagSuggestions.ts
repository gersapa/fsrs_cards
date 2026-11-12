import type {
  FsrsCardsClient,
  MediaTagSuggestionOut,
} from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

const SUGGESTION_LIMIT = 8;
const OPEN_DELAY_MS = 250;

export interface MediaTagSuggestionState {
  items: MediaTagSuggestionOut[];
  pending: boolean;
}

const EMPTY: MediaTagSuggestionState = { items: [], pending: false };

/** Fetch suggestions once for the single image currently open in the tag dialog. */
export function useMediaTagSuggestions(
  client: FsrsCardsClient,
  mediaId: string | null,
): MediaTagSuggestionState {
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    if (mediaId === null) {
      setState(EMPTY);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState({ items: [], pending: true });
    const timer = window.setTimeout(() => {
      client
        .suggestMediaTags(mediaId, {
          limit: SUGGESTION_LIMIT,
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
  }, [client, mediaId]);

  return state;
}
