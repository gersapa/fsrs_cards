import type { SessionSummaryOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  describeSession,
  describeSessionScope,
  sessionHasDeckScope,
} from "../src/shell/sessionLabel";

function summary(
  overrides: Partial<SessionSummaryOut> = {},
): SessionSummaryOut {
  return {
    allow_ahead: false,
    coverage: {},
    created_at: "2026-11-10T00:00:00Z",
    ended_at: null,
    ended_reason: null,
    mode: "filtered",
    queue_as_of: "2026-11-10T00:00:00Z",
    scope: {},
    seed: 1,
    session_id: "00000000-0000-0000-0000-000000000001",
    settings: {},
    status: "active",
    target_count: null,
    updated_at: "2026-11-10T00:00:00Z",
    ...overrides,
  };
}

describe("session labels", () => {
  it("describes query, tag, group, card, and deck scopes", () => {
    expect(describeSessionScope({ query: "tag:biology" })).toBe("tag:biology");
    expect(describeSessionScope({ query: "prop:due<=0" })).toBe(
      "Search: prop:due<=0",
    );
    expect(describeSessionScope({ tag: "biology" })).toBe("Tag: biology");
    expect(
      describeSessionScope({ group_id: "00000000-0000-0000-0000-000000000002" }),
    ).toBe("Saved group");
    expect(describeSessionScope({ card_ids: ["a", "b", "c"] })).toBe(
      "3 cards selected",
    );
    expect(
      describeSessionScope({ deck_ids: ["deck-1"] }, (deckId) =>
        deckId === "deck-1" ? "Medicine > Cardiology" : null,
      ),
    ).toBe("Deck: Medicine > Cardiology");
    expect(describeSessionScope({ deck_ids: ["deck-1"] })).toBe("Deck set");
    expect(describeSessionScope({ deck_ids: ["a", "b"] })).toBe("2 decks");
    expect(describeSessionScope({})).toBe("All due cards");
  });

  it("knows which scopes need deck labels", () => {
    expect(sessionHasDeckScope({ deck_ids: ["deck-1"] })).toBe(true);
    expect(sessionHasDeckScope({ query: "tag:bio" })).toBe(false);
    expect(sessionHasDeckScope({ tag: "bio" })).toBe(false);
    expect(sessionHasDeckScope({})).toBe(false);
  });

  it("labels a set by kind and scope", () => {
    expect(describeSession(summary({ mode: "normal" }))).toBe(
      "set (All due cards)",
    );
    expect(
      describeSession(
        summary({ mode: "filtered", scope: { query: "tag:bio" } }),
      ),
    ).toBe("filtered set (tag:bio)");
  });
});
