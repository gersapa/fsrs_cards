import { describe, expect, it } from "vitest";

import type { DeckDailyLimitsOut, DeckOut } from "@fsrs-cards/api-client";
import {
  deckDraftFrom,
  deckInheritedLimit,
  limitText,
  parseOptionalLimit,
  todayDraftFrom,
  todayInheritedLimit,
} from "../src/panels/deckOptions/dailyLimits";

function deck(overrides: Partial<DeckOut> = {}): DeckOut {
  return {
    deck_id: "deck-1",
    parent_id: null,
    name: "Deck",
    preset_id: "preset-1",
    retention_override: null,
    branch_importance: 5,
    default_importance_tier: null,
    new_per_day: null,
    reviews_per_day: null,
    position: 0,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function limits(
  overrides: Partial<DeckDailyLimitsOut> = {},
): DeckDailyLimitsOut {
  return {
    deck_id: "deck-1",
    study_day: "2026-11-24",
    new_per_day: 20,
    reviews_per_day: 200,
    new_source: "preset",
    reviews_source: "preset",
    today: { new_per_day: null, reviews_per_day: null },
    deck: { new_per_day: null, reviews_per_day: null },
    preset: { new_per_day: 20, reviews_per_day: 200 },
    ...overrides,
  };
}

describe("parseOptionalLimit", () => {
  it("treats blank as no override", () => {
    expect(parseOptionalLimit("")).toEqual({ ok: true, value: null });
    expect(parseOptionalLimit("   ")).toEqual({ ok: true, value: null });
  });

  it("accepts whole non-negative numbers including zero", () => {
    expect(parseOptionalLimit("0")).toEqual({ ok: true, value: 0 });
    expect(parseOptionalLimit("12")).toEqual({ ok: true, value: 12 });
  });

  it("rejects negatives, fractions, and text", () => {
    expect(parseOptionalLimit("-1").ok).toBe(false);
    expect(parseOptionalLimit("1.5").ok).toBe(false);
    expect(parseOptionalLimit("many").ok).toBe(false);
  });
});

describe("draft builders", () => {
  it("renders blank for inherited deck limits", () => {
    expect(deckDraftFrom(deck())).toEqual({
      new_per_day: "",
      reviews_per_day: "",
    });
    expect(
      deckDraftFrom(deck({ new_per_day: 5, reviews_per_day: 0 })),
    ).toEqual({ new_per_day: "5", reviews_per_day: "0" });
  });

  it("renders blank for an absent today override", () => {
    expect(todayDraftFrom(limits())).toEqual({
      new_per_day: "",
      reviews_per_day: "",
    });
    expect(
      todayDraftFrom(
        limits({ today: { new_per_day: 3, reviews_per_day: 9 } }),
      ),
    ).toEqual({ new_per_day: "3", reviews_per_day: "9" });
  });
});

describe("inherited limits", () => {
  it("falls back from deck override to preset", () => {
    expect(deckInheritedLimit("new", undefined)).toBeUndefined();
    expect(
      deckInheritedLimit("new", { new_per_day: 20, reviews_per_day: 200 }),
    ).toBe(20);
    expect(
      deckInheritedLimit("reviews", { new_per_day: 20, reviews_per_day: 200 }),
    ).toBe(200);
  });

  it("uses the deck override before the preset for today", () => {
    expect(todayInheritedLimit(null, "new")).toBeUndefined();
    expect(
      todayInheritedLimit(
        limits({ deck: { new_per_day: 7, reviews_per_day: null } }),
        "new",
      ),
    ).toBe(7);
    expect(
      todayInheritedLimit(
        limits({ deck: { new_per_day: 7, reviews_per_day: null } }),
        "reviews",
      ),
    ).toBe(200);
  });

  it("renders a number as its placeholder text", () => {
    expect(limitText(undefined)).toBe("");
    expect(limitText(null)).toBe("");
    expect(limitText(0)).toBe("0");
    expect(limitText(20)).toBe("20");
  });
});
