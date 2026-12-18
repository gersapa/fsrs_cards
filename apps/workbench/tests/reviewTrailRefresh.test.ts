import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewHistoryEntry } from "../src/panels/review/reviewPeekHistory";
import {
  getReviewTrailSnapshot,
  resetReviewTrails,
  writeReviewTrail,
} from "../src/shell/reviewTrailStore";
import {
  refreshReviewTrailForNote,
  replaceReviewTrailCardContent,
  resetReviewTrailRefreshes,
  type TrailRefreshClient,
} from "../src/shell/reviewTrailRefresh";

function entry(
  id: string,
  cardId: string,
  noteId: string,
  question: string,
): ReviewHistoryEntry {
  return {
    id,
    card: {
      cardId,
      content: {
        note_id: noteId,
        question,
        answer: `answer ${question}`,
      },
    },
    rating: 3,
    presentation: null,
    selectedOptionIds: ["a"],
    typedInput: "",
    typedInputs: {},
    sessionId: null,
    source: "stream",
    mode: "standard",
    gradedAt: 1,
  } as unknown as ReviewHistoryEntry;
}

function client(
  content: Record<string, { note_id: string; question: string }>,
): TrailRefreshClient {
  return {
    getReviewCardContent: vi.fn(async (cardId: string) => {
      const fresh = content[cardId];
      if (!fresh) {
        throw new Error("missing");
      }
      return fresh as never;
    }),
  };
}

beforeEach(() => {
  resetReviewTrails();
  resetReviewTrailRefreshes();
});

describe("review trail refresh", () => {
  it("reloads matching entries and leaves grades and other notes alone", async () => {
    writeReviewTrail([
      entry("log-1", "card-a", "note-a", "old a"),
      entry("log-2", "card-b", "note-b", "old b"),
      entry("log-3", "card-a", "note-a", "old a again"),
    ]);

    await refreshReviewTrailForNote(client({
      "card-a": { note_id: "note-a", question: "new a" },
    }), "note-a");

    const trail = getReviewTrailSnapshot();
    expect(trail.map((item) => item.card.content.question)).toEqual([
      "new a",
      "old b",
      "new a",
    ]);
    expect(trail.map((item) => item.id)).toEqual(["log-1", "log-2", "log-3"]);
    expect(trail.map((item) => item.rating)).toEqual([3, 3, 3]);
  });

  it("keeps the snapshot when the refresh fails", async () => {
    writeReviewTrail([entry("log-1", "card-a", "note-a", "old a")]);

    await refreshReviewTrailForNote(client({}), "note-a");

    expect(getReviewTrailSnapshot()[0]?.card.content.question).toBe("old a");
  });

  it("does not fetch for a note that is not in the trail", async () => {
    writeReviewTrail([entry("log-1", "card-a", "note-a", "old a")]);
    const api = client({ "card-a": { note_id: "note-a", question: "new" } });

    await refreshReviewTrailForNote(api, "note-missing");

    expect(api.getReviewCardContent).not.toHaveBeenCalled();
  });

  it("replaces one card's content immediately", () => {
    writeReviewTrail([
      entry("log-1", "card-a", "note-a", "old a"),
      entry("log-2", "card-b", "note-a", "old b"),
    ]);

    replaceReviewTrailCardContent("card-a", {
      note_id: "note-a",
      question: "new a",
    } as never);

    const trail = getReviewTrailSnapshot();
    expect(trail[0]?.card.content.question).toBe("new a");
    expect(trail[1]?.card.content.question).toBe("old b");
  });
});
