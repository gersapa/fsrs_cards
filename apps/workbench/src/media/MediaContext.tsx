import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { FsrsCardsApiError, type MediaKind } from "@fsrs-cards/api-client";

import type { PanelServices } from "../shell/types";
import { normalizeMediaMime } from "./mediaMime";
import { createMediaUrlCache, type MediaUrlCache } from "./mediaUrlCache";

const THUMBNAIL_CACHE_ENTRIES = 512;
const THUMBNAIL_CACHE_BYTES = 16 * 1024 * 1024;

export function mediaKindFromMime(mimeType: string): MediaKind {
  const prefix = mimeType.split("/", 1)[0]?.toLowerCase();
  if (prefix === "image" || prefix === "video" || prefix === "audio") {
    return prefix;
  }
  return "other";
}

export interface MediaContextValue {
  resolveAndAcquire(mediaId: string): Promise<string>;
  release(mediaId: string): void;
  putLocal(mediaId: string, blob: Blob, mimeType?: string): void;
  peek(mediaId: string): string | null;
  peekKind(mediaId: string): MediaKind | null;
  peekMime(mediaId: string): string | null;
  invalidate(mediaIds: readonly string[]): void;
  ensureBlob(mediaId: string): Promise<Blob>;
  peekThumbnail(mediaId: string, maxEdge: number): string | null;
  acquireThumbnail(mediaId: string, maxEdge: number): string | null;
  releaseThumbnail(mediaId: string, maxEdge: number): void;
  putThumbnail(mediaId: string, maxEdge: number, blob: Blob): void;
}

/** Thumbnails of different edge sizes must not evict each other. */
export function thumbnailCacheKey(mediaId: string, maxEdge: number): string {
  return `${mediaId}:${maxEdge}`;
}

const MediaContext = createContext<MediaContextValue | null>(null);

export function useMediaContext(): MediaContextValue | null {
  return useContext(MediaContext);
}

export function MediaProvider({
  services,
  children,
}: {
  services: PanelServices;
  children: ReactNode;
}) {
  const cacheRef = useRef<MediaUrlCache | null>(null);
  if (cacheRef.current === null) {
    cacheRef.current = createMediaUrlCache();
  }
  const cache = cacheRef.current;
  const thumbnailCacheRef = useRef<MediaUrlCache | null>(null);
  if (thumbnailCacheRef.current === null) {
    thumbnailCacheRef.current = createMediaUrlCache({
      maxEntries: THUMBNAIL_CACHE_ENTRIES,
      maxBytes: THUMBNAIL_CACHE_BYTES,
    });
  }
  const thumbnails = thumbnailCacheRef.current;
  const inflight = useRef(new Map<string, Promise<Blob>>());
  const missing = useRef(new Set<string>());
  const deleted = useRef(new Set<string>());
  const kinds = useRef(new Map<string, MediaKind>());
  const mimes = useRef(new Map<string, string>());
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      cache.clear();
      thumbnails.clear();
      inflight.current.clear();
      kinds.current.clear();
      mimes.current.clear();
    };
  }, [cache, thumbnails]);

  useEffect(
    () =>
      services.events.on("media.changed", ({ mediaIds, deleted: removed }) => {
        for (const mediaId of mediaIds) {
          if (removed) {
            deleted.current.add(mediaId);
            cache.remove(mediaId);
            missing.current.delete(mediaId);
            kinds.current.delete(mediaId);
            mimes.current.delete(mediaId);
          } else {
            deleted.current.delete(mediaId);
            missing.current.delete(mediaId);
          }
        }
        if (removed) {
          // Thumbnails use media_id:maxEdge keys; clear them on a permanent
          // delete rather than trying to remove every cached edge.
          thumbnails.clear();
        }
      }),
    [cache, services.events, thumbnails],
  );

  const ensureBlob = useCallback(
    (mediaId: string): Promise<Blob> => {
      const existing = inflight.current.get(mediaId);
      if (existing !== undefined) {
        return existing;
      }
      const request = services.client
        .getMediaContent(mediaId)
        .then((blob) => {
          if (disposed.current || deleted.current.has(mediaId)) {
            throw new Error("The media is not available.");
          }
          missing.current.delete(mediaId);
          if (blob.type !== "") {
            kinds.current.set(mediaId, mediaKindFromMime(blob.type));
            const mime = normalizeMediaMime(blob.type);
            if (mime !== null) {
              mimes.current.set(mediaId, mime);
            }
          }
          return blob;
        })
        .catch((error: unknown) => {
          if (error instanceof FsrsCardsApiError && error.status === 404) {
            missing.current.add(mediaId);
          }
          throw error;
        })
        .finally(() => {
          inflight.current.delete(mediaId);
        });
      inflight.current.set(mediaId, request);
      return request;
    },
    [services.client],
  );

  const resolveAndAcquire = useCallback(
    (mediaId: string): Promise<string> => {
      const cached = cache.acquire(mediaId);
      if (cached !== null) {
        return Promise.resolve(cached);
      }
      if (deleted.current.has(mediaId) || missing.current.has(mediaId)) {
        return Promise.reject(new Error("The media is not available."));
      }

      return ensureBlob(mediaId).then((blob) => {
        cache.put(mediaId, blob);
        const url = cache.acquire(mediaId);
        if (url === null) {
          throw new Error("The media is not available.");
        }
        return url;
      });
    },
    [cache, ensureBlob],
  );

  const release = useCallback(
    (mediaId: string) => {
      cache.release(mediaId);
    },
    [cache],
  );

  const putLocal = useCallback(
    (mediaId: string, blob: Blob, mimeType?: string) => {
      const kind = mimeType ?? blob.type;
      if (kind !== undefined && kind !== "") {
        kinds.current.set(mediaId, mediaKindFromMime(kind));
        const mime = normalizeMediaMime(kind);
        if (mime !== null) {
          mimes.current.set(mediaId, mime);
        }
      }
      cache.put(mediaId, blob);
    },
    [cache],
  );

  const peek = useCallback((mediaId: string) => cache.peek(mediaId), [cache]);

  const peekKind = useCallback(
    (mediaId: string): MediaKind | null => kinds.current.get(mediaId) ?? null,
    [],
  );

  const peekMime = useCallback(
    (mediaId: string): string | null => mimes.current.get(mediaId) ?? null,
    [],
  );

  const invalidate = useCallback(
    (mediaIds: readonly string[]) => {
      for (const mediaId of mediaIds) {
        cache.remove(mediaId);
      }
    },
    [cache],
  );

  const peekThumbnail = useCallback(
    (mediaId: string, maxEdge: number) =>
      thumbnails.peek(thumbnailCacheKey(mediaId, maxEdge)),
    [thumbnails],
  );

  const acquireThumbnail = useCallback(
    (mediaId: string, maxEdge: number) =>
      thumbnails.acquire(thumbnailCacheKey(mediaId, maxEdge)),
    [thumbnails],
  );

  const releaseThumbnail = useCallback(
    (mediaId: string, maxEdge: number) =>
      thumbnails.release(thumbnailCacheKey(mediaId, maxEdge)),
    [thumbnails],
  );

  const putThumbnail = useCallback(
    (mediaId: string, maxEdge: number, blob: Blob) =>
      thumbnails.put(thumbnailCacheKey(mediaId, maxEdge), blob),
    [thumbnails],
  );

  const value = useMemo<MediaContextValue>(
    () => ({
      resolveAndAcquire,
      release,
      putLocal,
      peek,
      peekKind,
      peekMime,
      invalidate,
      ensureBlob,
      peekThumbnail,
      acquireThumbnail,
      releaseThumbnail,
      putThumbnail,
    }),
    [
      acquireThumbnail,
      ensureBlob,
      invalidate,
      peek,
      peekKind,
      peekMime,
      peekThumbnail,
      putLocal,
      putThumbnail,
      release,
      releaseThumbnail,
      resolveAndAcquire,
    ],
  );

  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}
