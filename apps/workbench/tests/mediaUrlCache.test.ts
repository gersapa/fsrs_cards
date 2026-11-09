import { describe, expect, it } from "vitest";

import { createMediaUrlCache } from "../src/media/mediaUrlCache";

function blob(size: number): Blob {
  return new Blob([new Uint8Array(size)]);
}

function cache(maxEntries = 4, maxBytes = 1024 * 1024) {
  let counter = 0;
  const created: string[] = [];
  const revoked: string[] = [];
  const instance = createMediaUrlCache({
    maxEntries,
    maxBytes,
    createObjectUrl: () => {
      counter += 1;
      const url = `blob:test-${counter}`;
      created.push(url);
      return url;
    },
    revokeObjectUrl: (url) => {
      revoked.push(url);
    },
  });
  return { instance, created, revoked };
}

describe("createMediaUrlCache", () => {
  it("puts, peeks, acquires, and releases", () => {
    const { instance, revoked } = cache();
    instance.put("a", blob(10));
    const url = instance.peek("a");
    expect(url).toBe("blob:test-1");
    expect(instance.acquire("a")).toBe(url);
    instance.release("a");
    instance.remove("a");
    expect(instance.has("a")).toBe(false);
    expect(revoked).toEqual(["blob:test-1"]);
  });

  it("evicts the least recently used unpinned entry", () => {
    const { instance, revoked } = cache(2);
    instance.put("a", blob(10));
    instance.put("b", blob(10));
    instance.acquire("a");
    instance.release("a");
    instance.put("c", blob(10));
    expect(instance.has("b")).toBe(false);
    expect(instance.has("a")).toBe(true);
    expect(instance.has("c")).toBe(true);
    expect(revoked).toContain("blob:test-2");
  });

  it("does not evict pinned entries", () => {
    const { instance } = cache(1);
    instance.put("a", blob(10));
    instance.acquire("a");
    instance.put("b", blob(10));
    instance.put("c", blob(10));
    expect(instance.has("a")).toBe(true);
    expect(instance.has("c")).toBe(true);
  });

  it("defers removal of a pinned entry until release", () => {
    const { instance, revoked } = cache();
    instance.put("a", blob(10));
    instance.acquire("a");
    instance.remove("a");
    expect(instance.has("a")).toBe(true);
    expect(revoked).toEqual([]);
    instance.release("a");
    expect(instance.has("a")).toBe(false);
    expect(revoked).toEqual(["blob:test-1"]);
  });

  it("evicts by byte size and clears everything", () => {
    const { instance, revoked } = cache(10, 25);
    instance.put("a", blob(10));
    instance.put("b", blob(10));
    instance.put("c", blob(10));
    expect(instance.byteSize()).toBeLessThanOrEqual(25);
    expect(instance.has("a")).toBe(false);
    instance.clear();
    expect(instance.entryCount()).toBe(0);
    expect(instance.byteSize()).toBe(0);
    expect(revoked).toHaveLength(3);
  });
});
