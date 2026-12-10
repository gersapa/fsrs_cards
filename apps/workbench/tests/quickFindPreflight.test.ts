import type {
  BrowserRowOut,
  CardBurialOut,
  CardRescheduleContextOut,
  CardSuspensionOut,
  FsrsCardsClient,
  ReviewQueueRequest,
  ReviewStreamOut,
  SessionCardContentOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import type { GuestMode } from "../src/shell/guestReview";
import {
  QUICK_FIND_SELECTION_CAP,
  buildQuickFindPreflight,
  unblockQuickFindCards,
  type QuickFindPreflightRequest,
} from "../src/shell/quickFind/quickFindPreflight";

interface FakeState {
  queues: Record<GuestMode, string[]>;
  /** Per-card due override, used by the learning-state probes. */
  due?: Record<string, string>;
  suspended?: Set<string>;
  buried?: Set<string>;
  missing?: Set<string>;
  contexts?: Record<string, CardRescheduleContextOut>;
}

function queue(cardIds: readonly string[], state: FakeState): ReviewStreamOut {
  return {
    as_of: "2026-12-10T12:00:00Z",
    counts: { learning: 0, review: 0, new: 0, total: cardIds.length },
    items: cardIds.map(
      (cardId) =>
        ({
          card_id: cardId,
          category: "review",
          state: 2,
          reps: 1,
          due: state.due?.[cardId] ?? "2026-01-01T00:00:00Z",
        }) as unknown as ReviewStreamOut["items"][number],
    ),
  };
}

function fakeClient(state: FakeState) {
  const suspended = state.suspended ?? new Set<string>();
  const buried = state.buried ?? new Set<string>();
  const missing = state.missing ?? new Set<string>();
  const contexts = state.contexts ?? {};

  function addToCram(cardId: string): void {
    if (!state.queues.cram.includes(cardId)) {
      state.queues.cram.push(cardId);
    }
  }

  return {
    getAdHocReviewQueue: vi.fn(async (body: ReviewQueueRequest) =>
      queue(state.queues[body.mode] ?? [], state),
    ),
    getCardSuspension: vi.fn(
      async (cardId: string): Promise<CardSuspensionOut> => ({
        card_id: cardId,
        suspended: suspended.has(cardId),
      }),
    ),
    getCardBurial: vi.fn(
      async (cardId: string): Promise<CardBurialOut> => ({
        card_id: cardId,
        buried: buried.has(cardId),
        until_day: null,
      }),
    ),
    getCardRescheduleContext: vi.fn(
      async (cardId: string): Promise<CardRescheduleContextOut> => {
        const context = contexts[cardId];
        if (!context) {
          throw new Error("no reschedule context");
        }
        return context;
      },
    ),
    getReviewCardContent: vi.fn(
      async (cardId: string): Promise<SessionCardContentOut> => {
        if (missing.has(cardId)) {
          throw new Error("404");
        }
        return {} as SessionCardContentOut;
      },
    ),
    unburyCard: vi.fn(async (cardId: string) => {
      buried.delete(cardId);
      addToCram(cardId);
    }),
    unsuspendCard: vi.fn(async (cardId: string) => {
      suspended.delete(cardId);
      addToCram(cardId);
    }),
  };
}

type FakeClient = ReturnType<typeof fakeClient>;

function preflight(client: FakeClient, request: QuickFindPreflightRequest) {
  return buildQuickFindPreflight(
    client as unknown as FsrsCardsClient,
    request,
  );
}

function row(overrides: Partial<BrowserRowOut>): BrowserRowOut {
  return {
    state: 2,
    due: "2026-01-01T00:00:00Z",
    days_until_due: 0,
    suspended: false,
    buried: false,
    ...overrides,
  } as unknown as BrowserRowOut;
}

function thinQueues(overrides: Partial<Record<GuestMode, string[]>> = {}) {
  return {
    standard: overrides.standard ?? [],
    forced: overrides.forced ?? [],
    cram: overrides.cram ?? [],
  };
}

const FUTURE = "2999-01-01T00:00:00Z";
const PAST = "2000-01-01T00:00:00Z";

describe("single-card preflight ladder", () => {
  it("uses Standard, then Forced, then Cram", async () => {
    const standard = await preflight(
      fakeClient({ queues: thinQueues({ standard: ["a"], forced: ["a"], cram: ["a"] }) }),
      { cardIds: ["a"], mode: "auto" },
    );
    expect(standard.mode).toBe("standard");
    expect(standard.requestedMode).toBe("auto");
    expect(standard.eligible).toEqual(["a"]);

    const forced = await preflight(
      fakeClient({ queues: thinQueues({ forced: ["a"], cram: ["a"] }) }),
      { cardIds: ["a"], mode: "auto" },
    );
    expect(forced.mode).toBe("forced");
    expect(forced.eligible).toEqual(["a"]);

    const cram = await preflight(
      fakeClient({ queues: thinQueues({ cram: ["a"] }) }),
      { cardIds: ["a"], mode: "auto" },
    );
    expect(cram.mode).toBe("cram");
    expect(cram.eligible).toEqual(["a"]);
  });

  it("blocks a card no mode serves and keeps the reason", async () => {
    const missing = await preflight(
      fakeClient({
        queues: thinQueues(),
        missing: new Set(["gone"]),
      }),
      { cardIds: ["gone"], mode: "auto" },
    );
    expect(missing.mode).toBeNull();
    expect(missing.eligible).toEqual([]);
    expect(missing.skipped).toEqual([
      { cardId: "gone", reason: "missing" },
    ]);

    const present = await preflight(
      fakeClient({ queues: thinQueues() }),
      { cardIds: ["resting"], mode: "auto" },
    );
    expect(present.mode).toBeNull();
    expect(present.skipped).toEqual([
      { cardId: "resting", reason: "not due" },
    ]);
  });
});

describe("explicit-mode preflight", () => {
  it("classifies every skip reason and filters eligibility", async () => {
    const client = fakeClient({
      queues: thinQueues({
        standard: ["std"],
        forced: ["std", "limit"],
        cram: ["std", "limit", "today", "live"],
      }),
      suspended: new Set(["suspended"]),
      buried: new Set(["buried"]),
      missing: new Set(["missing"]),
    });

    const result = await preflight(client, {
      cardIds: [
        "std",
        "limit",
        "today",
        "suspended",
        "buried",
        "live",
        "missing",
      ],
      mode: "standard",
      liveCardId: "live",
    });

    expect(result.mode).toBe("standard");
    expect(result.eligible).toEqual(["std"]);
    expect(result.skipped).toEqual([
      { cardId: "limit", reason: "over limit" },
      { cardId: "today", reason: "reviewed today" },
      { cardId: "suspended", reason: "suspended" },
      { cardId: "buried", reason: "buried" },
      { cardId: "live", reason: "live card" },
      { cardId: "missing", reason: "missing" },
    ]);
  });

  it("classifies Cram-only cards as reviewed today under Forced", async () => {
    const result = await preflight(
      fakeClient({ queues: thinQueues({ cram: ["today"] }) }),
      { cardIds: ["today"], mode: "forced" },
    );
    expect(result.mode).toBe("forced");
    expect(result.eligible).toEqual([]);
    expect(result.skipped).toEqual([
      { cardId: "today", reason: "reviewed today" },
    ]);
  });

  it("reads suspension and burial from a browser row without probing", async () => {
    const client = fakeClient({
      queues: thinQueues({
        standard: ["rowSuspended"],
        forced: ["rowSuspended"],
        cram: ["rowSuspended"],
      }),
    });
    const result = await preflight(client, {
      cardIds: ["rowSuspended"],
      mode: "standard",
      rows: { rowSuspended: row({ suspended: true }) },
    });
    expect(result.skipped).toEqual([
      { cardId: "rowSuspended", reason: "suspended" },
    ]);
    expect(client.getCardSuspension).not.toHaveBeenCalledWith("rowSuspended");
  });
});

describe("Forced-only not-due explanations", () => {
  function forcedOnlyState(
    overrides: Partial<FakeState> = {},
  ): FakeState {
    return {
      queues: thinQueues({ forced: ["card"], cram: ["card"] }),
      ...overrides,
    };
  }

  it("explains a future review row as not due and a due one as over limit", async () => {
    const future = await preflight(
      fakeClient(forcedOnlyState()),
      {
        cardIds: ["card"],
        mode: "standard",
        rows: {
          card: row({ state: 2, days_until_due: 3 }),
        },
      },
    );
    expect(future.skipped).toEqual([{ cardId: "card", reason: "not due" }]);

    const due = await preflight(
      fakeClient(forcedOnlyState()),
      {
        cardIds: ["card"],
        mode: "standard",
        rows: {
          card: row({ state: 2, days_until_due: 0 }),
        },
      },
    );
    expect(due.skipped).toEqual([{ cardId: "card", reason: "over limit" }]);
  });

  it("keeps a new card over the new limit as over limit", async () => {
    const result = await preflight(
      fakeClient(forcedOnlyState()),
      {
        cardIds: ["card"],
        mode: "standard",
        rows: {
          card: row({ state: 0, days_until_due: 0 }),
        },
      },
    );
    expect(result.skipped).toEqual([
      { cardId: "card", reason: "over limit" },
    ]);
  });

  it("uses a future learning due rather than days_until_due", async () => {
    const future = await preflight(
      fakeClient(forcedOnlyState()),
      {
        cardIds: ["card"],
        mode: "standard",
        rows: {
          card: row({ state: 1, due: FUTURE, days_until_due: 0 }),
        },
      },
    );
    expect(future.skipped).toEqual([{ cardId: "card", reason: "not due" }]);

    const due = await preflight(
      fakeClient(forcedOnlyState()),
      {
        cardIds: ["card"],
        mode: "standard",
        rows: {
          card: row({ state: 1, due: PAST, days_until_due: 0 }),
        },
      },
    );
    expect(due.skipped).toEqual([{ cardId: "card", reason: "over limit" }]);
  });

  it("uses the reschedule context when there is no row", async () => {
    const notDue = await preflight(
      fakeClient(
        forcedOnlyState({
          contexts: {
            card: {
              state: 2,
              days_until_due: 2,
              due_day: "2026-12-12",
              importance_tier: "a",
              today: "2026-12-10",
            },
          },
        }),
      ),
      { cardIds: ["card"], mode: "standard" },
    );
    expect(notDue.skipped).toEqual([{ cardId: "card", reason: "not due" }]);

    const due = await preflight(
      fakeClient(
        forcedOnlyState({
          contexts: {
            card: {
              state: 2,
              days_until_due: 0,
              due_day: "2026-12-10",
              importance_tier: "a",
              today: "2026-12-10",
            },
          },
        }),
      ),
      { cardIds: ["card"], mode: "standard" },
    );
    expect(due.skipped).toEqual([{ cardId: "card", reason: "over limit" }]);

    // A failed context probe leaves notDue unset, so the card reads as over
    // the limit rather than silently changing the explanation.
    const failed = await preflight(
      fakeClient(forcedOnlyState()),
      { cardIds: ["card"], mode: "standard" },
    );
    expect(failed.skipped).toEqual([
      { cardId: "card", reason: "over limit" },
    ]);
  });

  it("compares a learning queue item due when the context has no row", async () => {
    const result = await preflight(
      fakeClient(
        forcedOnlyState({
          due: { card: FUTURE },
          contexts: {
            card: {
              state: 1,
              days_until_due: 0,
              due_day: "2026-12-10",
              importance_tier: "a",
              today: "2026-12-10",
            },
          },
        }),
      ),
      { cardIds: ["card"], mode: "standard" },
    );
    expect(result.skipped).toEqual([{ cardId: "card", reason: "not due" }]);
  });
});

describe("unblocking skipped cards", () => {
  it("unburies and unsuspends, then the re-run includes the card", async () => {
    const client = fakeClient({
      queues: thinQueues(),
      suspended: new Set(["both"]),
      buried: new Set(["both"]),
    });

    const first = await preflight(client, { cardIds: ["both"], mode: "auto" });
    expect(first.mode).toBeNull();
    expect(first.skipped).toEqual([
      { cardId: "both", reason: "suspended" },
    ]);

    await unblockQuickFindCards(
      client as unknown as FsrsCardsClient,
      ["both"],
    );
    expect(client.unsuspendCard).toHaveBeenCalledWith("both");
    expect(client.unburyCard).toHaveBeenCalledWith("both");

    const second = await preflight(client, { cardIds: ["both"], mode: "auto" });
    expect(second.mode).toBe("cram");
    expect(second.eligible).toEqual(["both"]);
  });
});

describe("selection cap and order", () => {
  it("trims to the shared cap", async () => {
    const ids = Array.from(
      { length: QUICK_FIND_SELECTION_CAP + 5 },
      (_value, index) => `card-${index}`,
    );
    const result = await preflight(
      fakeClient({
        queues: thinQueues({ standard: ids, forced: ids, cram: ids }),
      }),
      { cardIds: ids, mode: "standard" },
    );
    expect(result.trimmed).toBe(5);
    expect(result.eligible).toHaveLength(QUICK_FIND_SELECTION_CAP);
    expect(result.eligible[0]).toBe("card-0");
  });

  it("keeps selection order rather than server queue order", async () => {
    const request: QuickFindPreflightRequest = {
      cardIds: ["b", "a"],
      mode: "forced",
    };
    const forward = await preflight(
      fakeClient({ queues: thinQueues({ forced: ["a", "b"] }) }),
      request,
    );
    const reversed = await preflight(
      fakeClient({ queues: thinQueues({ forced: ["b", "a"] }) }),
      request,
    );
    expect(forward.eligible).toEqual(["b", "a"]);
    expect(reversed.eligible).toEqual(["b", "a"]);
  });
});
