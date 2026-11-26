import type {
  ReviewStreamItemOut,
  SessionDeltaOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  currentSessionItem,
  describeSessionCounts,
  describeStreamCounts,
  fromSessionItem,
  fromStreamItem,
  patchSessionState,
  selectionModeFor,
  sessionDisplayKey,
  streamCountSegments,
  streamDisplayKey,
  streamFirstItem,
} from "../src/panels/review/reviewStream";

const content = {
  card_definition_id: "def-1",
  note_id: "note-1",
  note_type: "basic",
  note_type_name: "Basic",
  template: "basic_forward",
  template_name: "Forward",
  kind: "basic",
  answer_mode: null,
  allows_multiple_correct: false,
  multiple_correct_answers: false,
  question: "Q",
  answer: "A",
  options: [],
  css: "",
};

function sessionItem(overrides: Partial<SessionItemOut> = {}): SessionItemOut {
  return {
    item_id: "item-1",
    card_id: "card-1",
    preset_id: "preset-1",
    ordinal: 0,
    source_kind: "normal",
    status: "planned",
    importance_tier: "c",
    importance_value: 2,
    state: 2,
    due: "2026-11-02T10:00:00Z",
    reps: 4,
    lapses: 1,
    stability: 10,
    difficulty: 5,
    original_due: "2026-11-01T10:00:00Z",
    content,
    ...overrides,
  } as SessionItemOut;
}

function streamItem(
  overrides: Partial<ReviewStreamItemOut> = {},
): ReviewStreamItemOut {
  return {
    card_id: "card-1",
    preset_id: "preset-1",
    category: "review",
    importance_tier: "c",
    importance_value: 2,
    state: 2,
    due: "2026-11-02T10:00:00Z",
    reps: 4,
    lapses: 1,
    stability: 10,
    difficulty: 5,
    content,
    ...overrides,
  } as ReviewStreamItemOut;
}

describe("review stream view models", () => {
  it("maps a session item and keeps its item identity", () => {
    const view = fromSessionItem(sessionItem());

    expect(view.cardId).toBe("card-1");
    expect(view.itemId).toBe("item-1");
    expect(view.originalDue).toBe("2026-11-01T10:00:00Z");
    expect(view.presetId).toBe("preset-1");
    expect(view.importanceTier).toBe("c");
    expect(view.importanceValue).toBe(2);
  });

  it("maps a stream item without a session item identity", () => {
    const view = fromStreamItem(streamItem());

    expect(view.cardId).toBe("card-1");
    expect(view.itemId).toBeNull();
    expect(view.originalDue).toBeNull();
  });

  it("selects the next planned session item and the first stream item", () => {
    const state = {
      items: [sessionItem({ item_id: "item-1" }), sessionItem({ item_id: "item-2", card_id: "card-2" })],
      next_item_id: "item-2",
    } as unknown as SessionStateOut;

    expect(currentSessionItem(state)?.item_id).toBe("item-2");
    expect(currentSessionItem(null)).toBeNull();
    expect(streamFirstItem({ items: [streamItem()] } as never)?.card_id).toBe(
      "card-1",
    );
    expect(streamFirstItem(null)).toBeNull();
  });

  it("applies a post-grade delta to the local session queue", () => {
    const state = {
      session: { session_id: "session-1", status: "active" },
      counts: { planned: 2, reviewed: 0, skipped: 0, remaining: 2 },
      items: [
        sessionItem({ item_id: "item-1" }),
        sessionItem({ item_id: "item-2", card_id: "card-2" }),
        sessionItem({ item_id: "item-3", card_id: "card-3" }),
      ],
      next_item_id: "item-1",
    } as unknown as SessionStateOut;
    const delta = {
      session: { session_id: "session-1", status: "active" },
      counts: { planned: 1, reviewed: 1, skipped: 0, remaining: 1 },
      next_item: sessionItem({ item_id: "item-3", card_id: "card-3" }),
    } as unknown as SessionDeltaOut;

    const patched = patchSessionState(state, delta, "item-1");

    expect(patched.items.map((entry) => entry.item_id)).toEqual([
      "item-3",
      "item-2",
    ]);
    expect(patched.next_item_id).toBe("item-3");
    expect(patched.counts.remaining).toBe(1);
  });

  it("clears the next item when a delta has no remaining card", () => {
    const state = {
      session: { session_id: "session-1", status: "active" },
      counts: { planned: 1, reviewed: 0, skipped: 0, remaining: 1 },
      items: [sessionItem()],
      next_item_id: "item-1",
    } as unknown as SessionStateOut;
    const delta = {
      session: { session_id: "session-1", status: "active" },
      counts: { planned: 0, reviewed: 1, skipped: 0, remaining: 0 },
      next_item: null,
    } as unknown as SessionDeltaOut;

    const patched = patchSessionState(state, delta, "item-1");

    expect(patched.items).toEqual([]);
    expect(patched.next_item_id).toBeNull();
  });

  it("changes the stream display key when a repetition reschedules the card", () => {
    const first = streamDisplayKey(streamItem());
    const nextRep = streamDisplayKey(streamItem({ reps: 5 }));
    const nextDue = streamDisplayKey(
      streamItem({ due: "2026-11-05T10:00:00Z" }),
    );

    expect(first).not.toBe(nextRep);
    expect(first).not.toBe(nextDue);
    expect(sessionDisplayKey("session-1", sessionItem())).toBe(
      "session:session-1:card-1",
    );
  });

  it("describes the stream counts", () => {
    expect(
      describeStreamCounts({ learning: 2, review: 8, new: 1, total: 11 }),
    ).toBe("10 due · 2 learning · 8 review · 1 new");
    expect(
      streamCountSegments({ learning: 2, review: 8, new: 1, total: 11 }),
    ).toEqual([
      { value: 10, label: "due", tone: "due" },
      { value: 2, label: "learning", tone: "learning" },
      { value: 8, label: "review", tone: "review" },
      { value: 1, label: "new", tone: "new" },
    ]);
  });

  it("describes session progress by what remains", () => {
    expect(
      describeSessionCounts({
        planned: 2,
        reviewed: 1,
        skipped: 3,
        remaining: 2,
      }),
    ).toBe("2 remaining · 1 reviewed · 3 dropped");
    expect(
      describeSessionCounts({
        planned: 0,
        reviewed: 4,
        skipped: 0,
        remaining: 0,
      }),
    ).toBe("0 remaining · 4 reviewed");
  });

  it("chooses the answer control from the card's correct set", () => {
    expect(selectionModeFor(content)).toBe("single");
    expect(
      selectionModeFor({ ...content, multiple_correct_answers: true }),
    ).toBe("multiple");
  });
});
