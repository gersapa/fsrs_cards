import type {
  BrowserRowOut,
  FsrsCardsClient,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  browserRowToResult,
  dedupeCardIds,
  rangeIds,
  semanticFieldPair,
  semanticHitToResult,
  type QuickResult,
} from "../src/panels/quickSearch/quickSearchResults";
import {
  getRetrievalStatusLite,
  indexSemanticBatch,
  searchSemantic,
} from "../src/panels/quickSearch/retrievalAdapter";

const row = {
  card_id: "card-1",
  note_id: "note-1",
  sort_field: "What is the capital?",
  answer: "Paris",
  note_type: "basic",
  fields: { front: "What is the capital?", back: "Paris" },
} as unknown as BrowserRowOut;

const noteType = {
  key: "basic",
  fields: [
    { name: "front", sort_field: true },
    { name: "back", sort_field: false },
  ],
  templates: [],
} as unknown as NoteTypeOut;

const hit = {
  note_id: "note-1",
  deck_id: "deck-1",
  note_type: "basic",
  fields: { front: "Question", back: "Answer" },
  tags: [],
  score: 0.8,
};

describe("quick search rows", () => {
  it("normalizes a browser row to the two display lines", () => {
    const result = browserRowToResult(row);
    expect(result).toMatchObject({
      kind: "card",
      id: "card-1",
      cardId: "card-1",
      noteId: "note-1",
      primary: "What is the capital?",
      secondary: "Paris",
    });
  });

  it("projects stored markup to clean display lines", () => {
    const media = "063044a2-9217-427d-92bb-fb60cebe74002";
    const front = `A man[media](media:${media})`;
    const back = `![x](media:${media}) <b>Back</b>`;
    const markup = {
      ...row,
      sort_field: front,
      answer: back,
      fields: { front, back },
    } as unknown as BrowserRowOut;

    const result = browserRowToResult(markup);
    expect(result.primary).toBe("A man media");
    expect(result.secondary).toBe("x Back");

    expect(
      semanticFieldPair(
        { ...hit, fields: { front, back } },
        new Map([["basic", noteType]]),
      ),
    ).toEqual({ primary: "A man media", secondary: "x Back" });
  });

  it("uses the note type's sort field for semantic hits", () => {
    const pair = semanticFieldPair(hit, new Map([["basic", noteType]]));
    expect(pair).toEqual({ primary: "Question", secondary: "Answer" });

    const result = semanticHitToResult(
      hit,
      new Map([["basic", noteType]]),
      2,
    );
    expect(result).toMatchObject({
      kind: "note",
      id: "note-1",
      primary: "Question",
      secondary: "Answer",
      match: { rank: 2, score: 0.8 },
    });
  });

  it("falls back to the first fields when the note type is unknown", () => {
    expect(semanticFieldPair(hit, new Map())).toEqual({
      primary: "Question",
      secondary: "Answer",
    });
  });

  it("deduplicates card ids and builds contiguous ranges", () => {
    expect(dedupeCardIds(["a", "b", "a"])).toEqual(["a", "b"]);
    const results = [
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ] as QuickResult[];
    expect(rangeIds(results, 2, 0)).toEqual(new Set(["a", "b", "c"]));
    expect(rangeIds(results, 1, 1)).toEqual(new Set(["b"]));
    expect(rangeIds([], 0, 2)).toEqual(new Set());
  });
});

describe("retrieval adapter", () => {
  it("returns null when the retrieval methods are absent", async () => {
    const client = {} as FsrsCardsClient;
    expect(await getRetrievalStatusLite(client)).toBeNull();
    expect(await searchSemantic(client, "question", 2)).toBeNull();
    expect(await indexSemanticBatch(client)).toBeNull();
  });

  it("passes through status, search, and index results", async () => {
    const client = {
      async getRetrievalStatus() {
        return {
          available: true,
          indexed: 3,
          total: 5,
          coverage: 0.6,
          stale: true,
        };
      },
      async searchRetrieval() {
        return { items: [hit], matched: 7 };
      },
      async indexRetrievalBatch() {
        return { processed: 2, indexed: 5, total: 5, remaining: 0 };
      },
    } as unknown as FsrsCardsClient;

    expect(await getRetrievalStatusLite(client)).toEqual({
      available: true,
      indexed: 3,
      total: 5,
      coverage: 0.6,
      stale: true,
    });
    expect(await searchSemantic(client, "question", 2)).toEqual({
      items: [hit],
      matched: 7,
    });
    expect(await indexSemanticBatch(client)).toEqual({
      processed: 2,
      indexed: 5,
      total: 5,
      remaining: 0,
    });
  });

  it("degrades when retrieval calls throw", async () => {
    const client = {
      async getRetrievalStatus() {
        throw new Error("offline");
      },
      async searchRetrieval() {
        throw new Error("offline");
      },
      async indexRetrievalBatch() {
        throw new Error("offline");
      },
    } as unknown as FsrsCardsClient;
    expect(await getRetrievalStatusLite(client)).toBeNull();
    expect(await searchSemantic(client, "q", 2)).toBeNull();
    expect(await indexSemanticBatch(client)).toBeNull();
  });
});
