/**
 * Object-URL cache for authenticated media blobs.
 *
 * Entries are pinned while a mounted image holds them; eviction skips pinned
 * entries, so a visible image never loses its URL. The cache is injectable so
 * the LRU policy can be tested without a DOM.
 */

export interface MediaUrlCacheOptions {
  maxEntries?: number;
  maxBytes?: number;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

interface CacheEntry {
  url: string;
  size: number;
  pins: number;
  lastUsed: number;
  pendingRemoval: boolean;
}

export interface MediaUrlCache {
  peek(id: string): string | null;
  acquire(id: string): string | null;
  release(id: string): void;
  put(id: string, blob: Blob): void;
  remove(id: string): void;
  clear(): void;
  entryCount(): number;
  byteSize(): number;
  has(id: string): boolean;
}

export const DEFAULT_MEDIA_CACHE_ENTRIES = 64;
export const DEFAULT_MEDIA_CACHE_BYTES = 64 * 1024 * 1024;

export function createMediaUrlCache(
  options: MediaUrlCacheOptions = {},
): MediaUrlCache {
  const maxEntries = options.maxEntries ?? DEFAULT_MEDIA_CACHE_ENTRIES;
  const maxBytes = options.maxBytes ?? DEFAULT_MEDIA_CACHE_BYTES;
  const createObjectUrl =
    options.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeObjectUrl =
    options.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const entries = new Map<string, CacheEntry>();
  let tick = 0;
  let bytes = 0;

  function drop(id: string): void {
    const entry = entries.get(id);
    if (entry === undefined) {
      return;
    }
    revokeObjectUrl(entry.url);
    bytes -= entry.size;
    entries.delete(id);
  }

  function evict(protectedId: string | null): void {
    while (entries.size > maxEntries || bytes > maxBytes) {
      let victim: string | null = null;
      let oldest = Number.POSITIVE_INFINITY;
      for (const [id, entry] of entries) {
        if (entry.pins > 0 || id === protectedId) {
          continue;
        }
        if (entry.lastUsed < oldest) {
          oldest = entry.lastUsed;
          victim = id;
        }
      }
      if (victim === null) {
        return;
      }
      drop(victim);
    }
  }

  return {
    peek(id) {
      return entries.get(id)?.url ?? null;
    },
    acquire(id) {
      const entry = entries.get(id);
      if (entry === undefined) {
        return null;
      }
      entry.pins += 1;
      entry.lastUsed = ++tick;
      return entry.url;
    },
    release(id) {
      const entry = entries.get(id);
      if (entry === undefined) {
        return;
      }
      entry.pins = Math.max(0, entry.pins - 1);
      entry.lastUsed = ++tick;
      if (entry.pins === 0 && entry.pendingRemoval) {
        drop(id);
        return;
      }
      evict(null);
    },
    put(id, blob) {
      if (entries.has(id)) {
        return;
      }
      entries.set(id, {
        url: createObjectUrl(blob),
        size: blob.size,
        pins: 0,
        lastUsed: ++tick,
        pendingRemoval: false,
      });
      bytes += blob.size;
      evict(id);
    },
    remove(id) {
      const entry = entries.get(id);
      if (entry === undefined) {
        return;
      }
      if (entry.pins > 0) {
        entry.pendingRemoval = true;
        return;
      }
      drop(id);
    },
    clear() {
      for (const id of [...entries.keys()]) {
        drop(id);
      }
      bytes = 0;
    },
    entryCount() {
      return entries.size;
    },
    byteSize() {
      return bytes;
    },
    has(id) {
      return entries.has(id);
    },
  };
}
