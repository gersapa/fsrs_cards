import type { DeckOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import { deckPathLabel, parseDeckPath } from "../src/shell/deckPath";

function deck(
  deck_id: string,
  name: string,
  parent_id: string | null = null,
): DeckOut {
  return {
    deck_id,
    parent_id,
    name,
    preset_id: "preset-1",
    retention_override: null,
    priority_weight: 50,
    position: 0,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

describe("parseDeckPath", () => {
  it("splits and trims parent::child paths", () => {
    expect(parseDeckPath("USMLE::Step1::Cardiology")).toEqual([
      "USMLE",
      "Step1",
      "Cardiology",
    ]);
    expect(parseDeckPath("  USMLE :: Step1  ")).toEqual(["USMLE", "Step1"]);
  });

  it("accepts a single root deck", () => {
    expect(parseDeckPath("USMLE")).toEqual(["USMLE"]);
  });

  it("rejects empty segments and blank input", () => {
    expect(parseDeckPath("")).toBeNull();
    expect(parseDeckPath("USMLE::")).toBeNull();
    expect(parseDeckPath("::Step1")).toBeNull();
    expect(parseDeckPath("USMLE::::Step1")).toBeNull();
  });
});

describe("deckPathLabel", () => {
  it("builds the full path from parent links", () => {
    const root = deck("root", "USMLE");
    const step1 = deck("step1", "Step1", "root");
    const cardio = deck("cardio", "Cardiology", "step1");
    const byId = new Map([
      [root.deck_id, root],
      [step1.deck_id, step1],
      [cardio.deck_id, cardio],
    ]);

    expect(deckPathLabel(cardio, byId)).toBe("USMLE::Step1::Cardiology");
    expect(deckPathLabel(root, byId)).toBe("USMLE");
  });

  it("falls back to the name when a parent is missing", () => {
    const orphan = deck("orphan", "Cardiology", "missing");
    expect(deckPathLabel(orphan, new Map([[orphan.deck_id, orphan]]))).toBe(
      "Cardiology",
    );
  });
});
