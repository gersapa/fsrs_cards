import { useEffect, useState } from "react";
import type { MediaKind } from "@fsrs-cards/api-client";

import { useMediaContext } from "./MediaContext";

export type MediaAssetState = "loading" | "ready" | "missing";

export interface MediaAsset {
  url: string | null;
  /** Known from the response type, or from the upload's canonical MIME. */
  kind: MediaKind | null;
  /** Normalized MIME essence (for example `image/svg+xml`), when known. */
  mimeType: string | null;
  state: MediaAssetState;
}

/**
 * Acquire a media blob URL and release it when the mounted element unmounts.
 * The URL is pinned while mounted, so a playing video is never revoked.
 */
export function useMediaAsset(mediaId: string): MediaAsset {
  const media = useMediaContext();
  const [url, setUrl] = useState<string | null>(
    () => media?.peek(mediaId) ?? null,
  );
  const [kind, setKind] = useState<MediaKind | null>(
    () => media?.peekKind(mediaId) ?? null,
  );
  const [mimeType, setMimeType] = useState<string | null>(
    () => media?.peekMime(mediaId) ?? null,
  );
  const [state, setState] = useState<MediaAssetState>(
    url === null ? "loading" : "ready",
  );

  useEffect(() => {
    const initial = media?.peek(mediaId) ?? null;
    setUrl(initial);
    setKind(media?.peekKind(mediaId) ?? null);
    setMimeType(media?.peekMime(mediaId) ?? null);
    setState(initial === null ? "loading" : "ready");
    if (media === null) {
      setState("missing");
      return;
    }

    let cancelled = false;
    let acquired = false;
    media
      .resolveAndAcquire(mediaId)
      .then((resolved) => {
        if (cancelled) {
          media.release(mediaId);
          return;
        }
        acquired = true;
        setUrl(resolved);
        setKind(media.peekKind(mediaId));
        setMimeType(media.peekMime(mediaId));
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setState("missing");
        }
      });

    return () => {
      cancelled = true;
      if (acquired) {
        media.release(mediaId);
      }
    };
  }, [media, mediaId]);

  return { url, kind, mimeType, state };
}
