import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { FsrsCardsApiError } from "@fsrs-cards/api-client";

import type { PanelServices } from "../shell/types";
import { createMediaUrlCache, type MediaUrlCache } from "./mediaUrlCache";

const THUMBNAIL_CACHE_ENTRIES = 512;
const THUMBNAIL_CACHE_BYTES = 16 * 1024 * 1024;

export interface MediaContextValue {
  resolveAndAcquire(mediaId: string): Promise<string>;
  release(mediaId: string): void;
  putLocal(mediaId: string, blob: Blob): void;
  peek(mediaId: string): string | null;
  invalidate(mediaIds: readonly string[]): void;
  ensureBlob(mediaId: string): Promise<Blob>;
  peekThumbnail(mediaId: string): string | null;
  acquireThumbnail(mediaId: string): string | null;
  releaseThumbnail(mediaId: string): void;
  putThumbnail(mediaId: string, blob: Blob): void;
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
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      cache.clear();
      thumbnails.clear();
      inflight.current.clear();
    };
  }, [cache, thumbnails]);

  useEffect(
    () =>
      services.events.on("media.changed", ({ mediaIds, deleted: removed }) => {
        for (const mediaId of mediaIds) {
          if (removed) {
            deleted.current.add(mediaId);
            cache.remove(mediaId);
            thumbnails.remove(mediaId);
            missing.current.delete(mediaId);
          } else {
            deleted.current.delete(mediaId);
            missing.current.delete(mediaId);
          }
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
            throw new Error("The image is not available.");
          }
          missing.current.delete(mediaId);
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
        return Promise.reject(new Error("The image is not available."));
      }

      return ensureBlob(mediaId).then((blob) => {
        cache.put(mediaId, blob);
        const url = cache.acquire(mediaId);
        if (url === null) {
          throw new Error("The image is not available.");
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
    (mediaId: string, blob: Blob) => {
      cache.put(mediaId, blob);
    },
    [cache],
  );

  const peek = useCallback((mediaId: string) => cache.peek(mediaId), [cache]);

  const invalidate = useCallback(
    (mediaIds: readonly string[]) => {
      for (const mediaId of mediaIds) {
        cache.remove(mediaId);
        thumbnails.remove(mediaId);
      }
    },
    [cache, thumbnails],
  );

  const peekThumbnail = useCallback(
    (mediaId: string) => thumbnails.peek(mediaId),
    [thumbnails],
  );

  const acquireThumbnail = useCallback(
    (mediaId: string) => thumbnails.acquire(mediaId),
    [thumbnails],
  );

  const releaseThumbnail = useCallback(
    (mediaId: string) => thumbnails.release(mediaId),
    [thumbnails],
  );

  const putThumbnail = useCallback(
    (mediaId: string, blob: Blob) => thumbnails.put(mediaId, blob),
    [thumbnails],
  );

  const value = useMemo<MediaContextValue>(
    () => ({
      resolveAndAcquire,
      release,
      putLocal,
      peek,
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
