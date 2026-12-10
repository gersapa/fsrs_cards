import {
  FsrsCardsApiError,
  type ReviewStreamItemOut,
  type ReviewStreamOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  classifyGuestCard,
  classifyGuestCards,
  guestAdvance,
  guestCurrentItem,
  guestDisplayKey,
  guestHistorySource,
  guestItems,
  guestReinsert,
  isDailyLimitError,
  resolveSingleCardMode,
  startGuestBatchState,
  type GuestCardProbe,
  type GuestMode,
} from "../src/shell/guestReview";

function item(
  cardId: string,
  overrides: Partial<ReviewStreamItemOut> = {},
): ReviewStreamItemOut {
  return {
    card_id: cardId,
    category: "review",
    state: 2,
    reps: 3,
    due: "2026-12-10T00:00:00Z",
    ...overrides,
  } as unknown as ReviewStreamItemOut;
}

function queue(items: ReviewStreamItemOut[]): ReviewStreamOut {
  return {
    as_of: "2026-12-10T12:00:00Z",
    counts: { learning: 0, review: 0, new: 0, total: items.length },
    items,
  };
}

function probe(overrides: Partial<GuestCardProbe> = {}): GuestCardProbe {
  return {
    cardId: "card-1",
    inStandard: false,
    inForced: false,
    inCram: false,
    ...overrides,
  };
}

describe("single-card mode ladder", () => {
  it("uses Standard, then Forced, then Cram", () => {
    expect(
      resolveSingleCardMode({ standard: true, forced: true, cram: true }),
    ).toBe("standard");
    expect(
      resolveSingleCardMode({ standard: false, forced: true, cram: true }),
    ).toBe("forced");
    expect(
      resolveSingleCardMode({ standard: false, forced: false, cram: true }),
    ).toBe("cram");
    expect(
      resolveSingleCardMode({ standard: false, forced: false, cram: false }),
    ).toBeNull();
  });

});

describe("guest card classification", () => {
  it("accepts a card in the target queue", () => {
    for (const mode of ["standard", "forced", "cram"] as GuestMode[]) {
      const flags = {
        inStandard: mode === "standard",
        inForced: mode === "forced",
        inCram: mode === "cram",
      };
      expect(classifyGuestCard(probe(flags), mode)).toEqual({
        cardId: "card-1",
        reason: null,
      });
    }
  });

  it("skips blocked cards before looking at queue membership", () => {
    const inAll = { inStandard: true, inForced: true, inCram: true };
    expect(
      classifyGuestCard(probe({ ...inAll, live: true }), "standard").reason,
    ).toBe("live card");
    expect(
      classifyGuestCard(
        probe({ ...inAll, live: true, suspended: true, buried: true }),
        "standard",
      ).reason,
    ).toBe("live card");
    expect(
      classifyGuestCard(
        probe({ ...inAll, suspended: true, buried: true }),
        "standard",
      ).reason,
    ).toBe("suspended");
    expect(
      classifyGuestCard(probe({ ...inAll, buried: true }), "standard").reason,
    ).toBe("buried");
    expect(
      classifyGuestCard(
        probe({ ...inAll, live: true, present: false }),
        "cram",
      ).reason,
    ).toBe("live card");
  });

  it("explains a Standard skip as over limit, reviewed today, missing, or not due", () => {
    expect(
      classifyGuestCard(probe({ inForced: true }), "standard").reason,
    ).toBe("over limit");
    expect(
      classifyGuestCard(probe({ inForced: true, inCram: true }), "standard")
        .reason,
    ).toBe("over limit");
    expect(
      classifyGuestCard(probe({ inCram: true }), "standard").reason,
    ).toBe("reviewed today");
    expect(
      classifyGuestCard(probe({ present: false }), "standard").reason,
    ).toBe("missing");
    expect(classifyGuestCard(probe(), "standard").reason).toBe("not due");
  });

  it("distinguishes a Forced-only future card from a limit-excluded card", () => {
    // Future review not reviewed today: Forced-only because it is not due.
    expect(
      classifyGuestCard(
        probe({ inForced: true, inCram: true, notDue: true }),
        "standard",
      ).reason,
    ).toBe("not due");
    // Future learning step not reviewed today: also not due.
    expect(
      classifyGuestCard(
        probe({ inForced: true, inCram: true, notDue: true }),
        "standard",
      ).reason,
    ).toBe("not due");
    // New over the new limit: Forced-only because a daily limit excluded it.
    expect(
      classifyGuestCard(
        probe({ inForced: true, inCram: true, notDue: false }),
        "standard",
      ).reason,
    ).toBe("over limit");
    // Due review over the review limit.
    expect(
      classifyGuestCard(
        probe({ inForced: true, inCram: true, notDue: false }),
        "standard",
      ).reason,
    ).toBe("over limit");
    // An unknown due flag keeps the historical over-limit label.
    expect(
      classifyGuestCard(probe({ inForced: true, inCram: true }), "standard")
        .reason,
    ).toBe("over limit");
  });

  it("prefers queue membership over a missing card", () => {
    expect(
      classifyGuestCard(probe({ inForced: true, present: false }), "standard")
        .reason,
    ).toBe("over limit");
    expect(
      classifyGuestCard(probe({ inCram: true, present: false }), "standard")
        .reason,
    ).toBe("reviewed today");
  });

  it("explains a Forced skip as reviewed today, missing, or not due", () => {
    expect(
      classifyGuestCard(probe({ inCram: true }), "forced").reason,
    ).toBe("reviewed today");
    expect(
      classifyGuestCard(probe({ present: false }), "forced").reason,
    ).toBe("missing");
    expect(classifyGuestCard(probe(), "forced").reason).toBe("not due");
  });

  it("explains a Cram skip as missing or not due", () => {
    expect(
      classifyGuestCard(probe({ present: false }), "cram").reason,
    ).toBe("missing");
    expect(classifyGuestCard(probe(), "cram").reason).toBe("not due");
    // present defaults to true, so an unset flag is not missing.
    expect(classifyGuestCard(probe(), "standard").reason).toBe("not due");
  });
});

describe("guest preflight", () => {
  it("preserves selection order for eligible and skipped cards", () => {
    const preflight = classifyGuestCards(
      [
        probe({ cardId: "due", inStandard: true }),
        probe({ cardId: "missing", present: false }),
        probe({ cardId: "limit", inForced: true }),
        probe({ cardId: "today", inCram: true }),
        probe({ cardId: "buried", inCram: true, buried: true }),
        probe({ cardId: "new", inStandard: true }),
      ],
      "standard",
    );
    expect(preflight).toEqual({
      mode: "standard",
      eligible: ["due", "new"],
      skipped: [
        { cardId: "missing", reason: "missing" },
        { cardId: "limit", reason: "over limit" },
        { cardId: "today", reason: "reviewed today" },
        { cardId: "buried", reason: "buried" },
      ],
    });
  });
});

describe("guest queue items", () => {
  it("filters to the requested cards in server order", () => {
    const server = queue([
      item("a"),
      item("b"),
      item("c"),
      item("d"),
    ]);
    expect(guestItems(["d", "a", "d", "c"], server).map((row) => row.card_id))
      .toEqual(["a", "c", "d"]);
  });

  it("omits requested cards the server did not serve", () => {
    expect(
      guestItems(["a", "missing"], queue([item("a")])).map(
        (row) => row.card_id,
      ),
    ).toEqual(["a"]);
  });
});

describe("guest batch cursor", () => {
  const a = item("a");
  const b = item("b");
  const c = item("c");

  it("starts only with items and points at the first card", () => {
    expect(startGuestBatchState([], "standard", "Selection")).toBeNull();
    const state = startGuestBatchState([a, b], "forced", "Selection");
    expect(state).toMatchObject({
      mode: "forced",
      index: 0,
      label: "Selection",
    });
    expect(guestCurrentItem(state!)).toBe(a);
  });

  it("advances until the batch is exhausted", () => {
    const state = startGuestBatchState([a, b], "standard", null)!;
    const second = guestAdvance(state)!;
    expect(second.index).toBe(1);
    expect(guestCurrentItem(second)).toBe(b);
    expect(guestAdvance(second)).toBeNull();
  });

  it("moves back to an advanced card without duplicating it", () => {
    const state = startGuestBatchState([a, b], "standard", null)!;
    const advanced = guestAdvance(state)!;
    const restored = guestReinsert(advanced, a, 0);
    expect(restored.items.map((row) => row.card_id)).toEqual(["a", "b"]);
    expect(restored.index).toBe(0);
    expect(guestCurrentItem(restored)).toBe(a);
  });

  it("reinserts at the batch position and clamps the index", () => {
    const state = startGuestBatchState([a, c], "standard", null)!;
    const restored = guestReinsert(state, b, 1);
    expect(restored.items.map((row) => row.card_id)).toEqual(["a", "b", "c"]);
    expect(restored.index).toBe(1);
    expect(guestCurrentItem(restored)).toBe(b);

    expect(guestReinsert(state, b, -10).index).toBe(0);
    expect(guestReinsert(state, b, 99).index).toBe(2);
    expect(guestReinsert(state, b, 99).items.map((row) => row.card_id))
      .toEqual(["a", "c", "b"]);
  });
});

describe("guest display keys", () => {
  it("changes with card, state, repetitions, and due, and ignores mode", () => {
    const base = item("a");
    const key = guestDisplayKey(base, "standard");
    expect(key.startsWith("guest:")).toBe(true);
    expect(guestDisplayKey(base, "standard")).toBe(key);
    expect(guestDisplayKey(item("b"), "standard")).not.toBe(key);
    expect(guestDisplayKey(item("a", { state: 3 }), "standard")).not.toBe(key);
    expect(guestDisplayKey(item("a", { reps: 4 }), "standard")).not.toBe(key);
    expect(
      guestDisplayKey(item("a", { due: "2026-12-11T00:00:00Z" }), "standard"),
    ).not.toBe(key);
    // A mode switch (Standard -> Forced after a 409) is the same repetition.
    expect(guestDisplayKey(base, "cram")).toBe(key);
  });
});

describe("guest history source", () => {
  it("marks Cram as cram and the other modes as stream", () => {
    expect(guestHistorySource("cram")).toBe("cram");
    expect(guestHistorySource("standard")).toBe("stream");
    expect(guestHistorySource("forced")).toBe("stream");
  });
});

describe("daily-limit detection", () => {
  it("recognizes the one refusal that pauses a guest batch", () => {
    expect(
      isDailyLimitError(
        new FsrsCardsApiError(409, "daily_limit_exceeded", "Limit reached."),
      ),
    ).toBe(true);
    expect(
      isDailyLimitError({ status: 409, code: "daily_limit_exceeded" }),
    ).toBe(true);
    expect(isDailyLimitError({ code: "daily_limit_exceeded" })).toBe(true);
    // A 409 alone is not the daily-limit refusal; the code must match.
    expect(isDailyLimitError({ status: 409 })).toBe(false);
  });

  it("does not match other errors", () => {
    expect(
      isDailyLimitError(new FsrsCardsApiError(500, "internal_error", "Boom")),
    ).toBe(false);
    expect(
      isDailyLimitError(new FsrsCardsApiError(409, "duplicate_review", "Dup")),
    ).toBe(false);
    expect(isDailyLimitError(new Error("offline"))).toBe(false);
    expect(isDailyLimitError(null)).toBe(false);
  });
});
