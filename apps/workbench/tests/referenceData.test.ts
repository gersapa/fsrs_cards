import type { FsrsCardsClient } from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_IMPORTANCE_LABELS,
  DEFAULT_RETENTION_OPTIONS,
  ensureReferenceData,
  readReferenceData,
} from "../src/shell/referenceData";

type FakeClient = FsrsCardsClient & {
  listNoteTypes: ReturnType<typeof vi.fn>;
  listDecks: ReturnType<typeof vi.fn>;
  listImportanceLabels: ReturnType<typeof vi.fn>;
  listTags: ReturnType<typeof vi.fn>;
  getSettings: ReturnType<typeof vi.fn>;
};

function makeClient(): FakeClient {
  return {
    listNoteTypes: vi.fn(async () => []),
    listDecks: vi.fn(async () => []),
    listImportanceLabels: vi.fn(async () => []),
    listTags: vi.fn(async () => []),
    getSettings: vi.fn(async () => ({ retention_options: [] })),
  } as unknown as FakeClient;
}

describe("reference data cache", () => {
  it("fetches the five references once and fills in empty defaults", async () => {
    const client = makeClient();
    const data = await ensureReferenceData(client);

    expect(client.listNoteTypes).toHaveBeenCalledTimes(1);
    expect(client.listDecks).toHaveBeenCalledTimes(1);
    expect(client.listImportanceLabels).toHaveBeenCalledTimes(1);
    expect(client.listTags).toHaveBeenCalledTimes(1);
    expect(client.getSettings).toHaveBeenCalledTimes(1);
    expect(data.labels).toEqual(DEFAULT_IMPORTANCE_LABELS);
    expect(data.retentionOptions).toEqual(DEFAULT_RETENTION_OPTIONS);
    expect(readReferenceData(client)).toBe(data);
  });

  it("shares one in-flight batch between concurrent callers", async () => {
    const client = makeClient();
    const [first, second] = await Promise.all([
      ensureReferenceData(client),
      ensureReferenceData(client),
    ]);

    expect(first).toBe(second);
    expect(client.listNoteTypes).toHaveBeenCalledTimes(1);
    expect(client.getSettings).toHaveBeenCalledTimes(1);
  });

  it("returns a fresh snapshot without another request", async () => {
    const client = makeClient();
    await ensureReferenceData(client);
    await ensureReferenceData(client, { maxAgeMs: 10_000 });

    expect(client.listNoteTypes).toHaveBeenCalledTimes(1);
  });

  it("refetches when the caller demands the network", async () => {
    const client = makeClient();
    await ensureReferenceData(client);
    await ensureReferenceData(client, { maxAgeMs: 0 });

    expect(client.listNoteTypes).toHaveBeenCalledTimes(2);
  });

  it("keeps caches isolated per client", async () => {
    const first = makeClient();
    const second = makeClient();

    await ensureReferenceData(first);
    expect(readReferenceData(second)).toBeNull();

    await ensureReferenceData(second);
    expect(first.listNoteTypes).toHaveBeenCalledTimes(1);
    expect(second.listNoteTypes).toHaveBeenCalledTimes(1);
  });

  it("keeps the last good snapshot when a refresh fails, then retries", async () => {
    const client = makeClient();
    const good = await ensureReferenceData(client);

    client.listDecks.mockRejectedValueOnce(new Error("boom"));
    await expect(
      ensureReferenceData(client, { maxAgeMs: 0 }),
    ).rejects.toThrow("boom");
    expect(readReferenceData(client)).toBe(good);

    const retried = await ensureReferenceData(client, { maxAgeMs: 0 });
    expect(retried).not.toBe(good);
    expect(client.listDecks).toHaveBeenCalledTimes(3);
  });
});
