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

export interface MediaContextValue {
  resolveAndAcquire(mediaId: string): Promise<string>;
  release(mediaId: string): void;
  putLocal(mediaId: string, blob: Blob): void;
  peek(mediaId: string): string | null;
  invalidate(mediaIds: readonly string[]): void;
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
  const inflight = useRef(new Map<string, Promise<void>>());
  const missing = useRef(new Set<string>());
  const deleted = useRef(new Set<string>());
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      cache.clear();
      inflight.current.clear();
    };
  }, [cache]);

  useEffect(
    () =>
      services.events.on("media.changed", ({ mediaIds, deleted: removed }) => {
        for (const mediaId of mediaIds) {
          if (removed) {
            deleted.current.add(mediaId);
            cache.remove(mediaId);
            missing.current.delete(mediaId);
          } else {
            deleted.current.delete(mediaId);
            missing.current.delete(mediaId);
          }
        }
      }),
    [cache, services.events],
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

      const pending =
        inflight.current.get(mediaId) ??
        (() => {
          const request = (async () => {
            const blob = await services.client.getMediaContent(mediaId);
            if (disposed.current || deleted.current.has(mediaId)) {
              throw new Error("The image is not available.");
            }
            cache.put(mediaId, blob);
            missing.current.delete(mediaId);
          })();
          inflight.current.set(mediaId, request);
          void request
            .finally(() => {
              inflight.current.delete(mediaId);
            })
            .catch(() => {});
          return request;
        })();

      return pending
        .then(() => {
          const url = cache.acquire(mediaId);
          if (url === null) {
            throw new Error("The image is not available.");
          }
          return url;
        })
        .catch((error: unknown) => {
          if (error instanceof FsrsCardsApiError && error.status === 404) {
            missing.current.add(mediaId);
          }
          throw error;
        });
    },
    [cache, services.client],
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

  const peek = useCallback(
    (mediaId: string) => cache.peek(mediaId),
    [cache],
  );

  const invalidate = useCallback(
    (mediaIds: readonly string[]) => {
      for (const mediaId of mediaIds) {
        cache.remove(mediaId);
      }
    },
    [cache],
  );

  const value = useMemo<MediaContextValue>(
    () => ({ resolveAndAcquire, release, putLocal, peek, invalidate }),
    [invalidate, peek, putLocal, release, resolveAndAcquire],
  );

  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}
