import type {
  ReviewStreamOut,
  SessionStateOut,
  SessionSummaryOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildReviewSummary,
  emptySummaryMessage,
  pendingStateCounts,
  sessionCoverage,
  summaryWorkloadScope,
} from "../src/panels/review/reviewSummary";

function sessionSummary(
  overrides: Partial<SessionSummaryOut> = {},
): SessionSummaryOut {
  return {
    session_id: "session-1",
    mode: "normal",
    status: "active",
    allow_ahead: false,
    seed: 1,
    target_count: null,
    coverage: {},
    scope: { deck_ids: [], card_ids: [], include_new: true },
    settings: {},
    queue_as_of: "2026-11-14T00:00:00Z",
    created_at: "2026-11-14T00:00:00Z",
    updated_at: "2026-11-14T00:00:00Z",
    ended_at: null,
    ended_reason: null,
    ...overrides,
  };
}

function sessionState(
  overrides: Partial<SessionStateOut> = {},
): SessionStateOut {
  return {
    counts: { planned: 10, remaining: 10, reviewed: 0, skipped: 0 },
    items: [],
    next_item_id: null,
    session: sessionSummary(),
    ...overrides,
  } as SessionStateOut;
}

function stream(
  counts: ReviewStreamOut["counts"],
): ReviewStreamOut {
  return { as_of: "2026-11-14T00:00:00Z", counts, items: [] };
}

describe("review summary model", () => {
  it("summarizes the stream with colored counts and a deck workload scope", () => {
    const model = buildReviewSummary({
      mode: "stream",
      state: null,
      stream: stream({ learning: 2, review: 8, new: 1, total: 11 }),
      deckScope: { deckId: "deck-1", label: "Medicine > Cardiology" },
    });
    expect(model.title).toBe("Medicine > Cardiology");
    expect(model.origin).toBe("Stream");
    expect(model.counts).toEqual([
      { key: "due", label: "Due", value: 10, tone: "due" },
      { key: "learning", label: "Learning", value: 2, tone: "learning" },
      { key: "review", label: "Review", value: 8, tone: "review" },
      { key: "new", label: "New", value: 1, tone: "new" },
    ]);
    expect(model.note).toContain("Available");
    expect(model.workloadScope).toEqual({ deckId: "deck-1", query: null });
    expect(model.hasItems).toBe(true);
  });

  it("labels an ad-hoc queue and skips its workload estimate", () => {
    const standard = buildReviewSummary({
      mode: "stream",
      state: null,
      stream: stream({ learning: 0, review: 2, new: 1, total: 3 }),
      deckScope: { deckId: "deck-1", label: "Deck" },
      adHoc: { label: "Selected 3 cards", mode: "standard" },
    });
    expect(standard.title).toBe("Selected 3 cards");
    expect(standard.origin).toBe("Ad-hoc review");
    expect(standard.note).toContain("daily limits apply");
    expect(standard.workloadScope).toBeNull();

    const forced = buildReviewSummary({
      mode: "stream",
      state: null,
      stream: stream({ learning: 0, review: 2, new: 1, total: 3 }),
      deckScope: { deckId: "deck-1", label: "Deck" },
      adHoc: { label: "Selected 3 cards", mode: "forced" },
    });
    expect(forced.origin).toBe("Ad-hoc review (forced)");
    expect(forced.note).toContain("bypassed");

    const cram = buildReviewSummary({
      mode: "stream",
      state: null,
      stream: stream({ learning: 0, review: 2, new: 1, total: 3 }),
      deckScope: { deckId: "deck-1", label: "Deck" },
      adHoc: { label: "Selected 3 cards", mode: "cram" },
    });
    expect(cram.origin).toBe("Cram");
    expect(cram.note).toContain("first grade today");
    expect(
      emptySummaryMessage(
        "stream",
        null,
        { deckId: null, label: "All decks" },
        { label: "Filter", mode: "standard" },
      ),
    ).toContain("Forced review");
  });

  it("summarizes a session's remaining counts and pending states", () => {
    const state = sessionState({
      counts: { planned: 6, remaining: 3, reviewed: 2, skipped: 1 },
      items: [
        { status: "planned", state: 0 },
        { status: "planned", state: 1 },
        { status: "planned", state: 2 },
        { status: "reviewed", state: 2 },
      ] as SessionStateOut["items"],
      session: sessionSummary({
        mode: "normal",
        settings: { new_limit: 20, review_limit: 100 },
        target_count: 6,
        scope: { deck_ids: ["deck-1"], card_ids: [], include_new: true },
      }),
    });
    const model = buildReviewSummary({
      mode: "session",
      state,
      stream: null,
      deckScope: { deckId: null, label: "All decks" },
    });
    expect(model.origin).toBe("Session");
    expect(model.counts).toEqual(
      expect.arrayContaining([
        { key: "remaining", label: "Remaining", value: 3 },
        { key: "reviewed", label: "Reviewed", value: 2 },
        { key: "planned", label: "Planned", value: 6 },
        { key: "skipped", label: "Dropped", value: 1 },
        { key: "pending-new", label: "New", value: 1, tone: "new" },
        { key: "pending-learning", label: "Learning", value: 1, tone: "learning" },
        { key: "pending-review", label: "Review", value: 1, tone: "review" },
      ]),
    );
    expect(model.limits).toEqual([
      { key: "new-limit", label: "New limit", value: "20" },
      { key: "review-limit", label: "Review limit", value: "100" },
    ]);
    expect(model.targets).toContainEqual({
      key: "target",
      label: "Target",
      value: "6 cards",
    });
    expect(model.workloadScope).toEqual({ deckId: "deck-1", query: null });
  });

  it("uses a query scope for the workload and notes filtered allowances", () => {
    const state = sessionState({
      session: sessionSummary({
        mode: "filtered",
        scope: { deck_ids: [], card_ids: [], include_new: true, query: "tag:verb" },
      }),
    });
    const model = buildReviewSummary({
      mode: "session",
      state,
      stream: null,
      deckScope: { deckId: null, label: "All decks" },
    });
    expect(model.origin).toBe("Filtered set");
    expect(model.note).toContain("bypassed");
    expect(model.workloadScope).toEqual({ deckId: null, query: "tag:verb" });
  });

  it("reports weighted coverage and omits an unrepresentable workload scope", () => {
    const state = sessionState({
      session: sessionSummary({
        mode: "weighted",
        target_count: 20,
        coverage: {
          requested_target: 20,
          effective_target: 18,
          allocated: 16,
          unallocated: 2,
          learning: 1,
          decks: [],
        },
        scope: { deck_ids: ["deck-1", "deck-2"], card_ids: [], include_new: true },
      }),
    });
    const model = buildReviewSummary({
      mode: "session",
      state,
      stream: null,
      deckScope: { deckId: null, label: "All decks" },
    });
    expect(model.origin).toBe("Weighted set");
    expect(model.note).toContain("normal allowances");
    expect(model.targets).toEqual(
      expect.arrayContaining([
        { key: "effective-target", label: "Effective target", value: "18" },
        { key: "allocated", label: "Allocated", value: "16" },
        { key: "unallocated", label: "Unallocated", value: "2" },
        { key: "learning-outside", label: "Learning outside", value: "1" },
      ]),
    );
    expect(model.workloadScope).toBeNull();
    expect(sessionCoverage(state.session)).not.toBeNull();
  });

  it("shows no Next card for an empty stream", () => {
    const model = buildReviewSummary({
      mode: "stream",
      state: null,
      stream: stream({ learning: 0, review: 0, new: 0, total: 0 }),
      deckScope: { deckId: null, label: "All decks" },
    });
    expect(model.hasItems).toBe(false);
    expect(emptySummaryMessage("stream", null, { deckId: null, label: "All decks" })).toBe(
      "Nothing is due today.",
    );
    expect(
      emptySummaryMessage(
        "session",
        sessionState({
          counts: { planned: 10, remaining: 0, reviewed: 10, skipped: 0 },
        }),
        { deckId: null, label: "All decks" },
      ),
    ).toBe("No cards are left in this session.");
  });

  it("exposes the pending state breakdown independently", () => {
    const counts = pendingStateCounts(
      sessionState({
        items: [
          { status: "planned", state: 0 },
          { status: "planned", state: 3 },
          { status: "planned", state: 2 },
          { status: "skipped", state: 0 },
        ] as SessionStateOut["items"],
      }),
    );
    expect(counts).toEqual([
      { key: "pending-new", label: "New", value: 1, tone: "new" },
      { key: "pending-learning", label: "Learning", value: 1, tone: "learning" },
      { key: "pending-review", label: "Review", value: 1, tone: "review" },
    ]);
  });

  it("returns null workload scopes for card selections", () => {
    const state = sessionState({
      session: sessionSummary({
        mode: "filtered",
        scope: { deck_ids: [], card_ids: ["card-1", "card-2"], include_new: true },
      }),
    });
    expect(summaryWorkloadScope("session", state, { deckId: null, label: "All" })).toBeNull();
    expect(summaryWorkloadScope("stream", null, { deckId: null, label: "All" })).toEqual({
      deckId: null,
      query: null,
    });
  });
});
