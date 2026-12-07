import type { DeckOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildDeckChoices,
  clampHighlight,
  filterDeckChoices,
  initialDeckIndex,
  selectionDeckState,
} from "../src/shell/deckPickerModel";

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
    branch_importance: 5,
    new_per_day: null,
    reviews_per_day: null,
    position: 0,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

const root = deck("root", "USMLE");
const step1 = deck("step1", "Step1", "root");
const cardio = deck("cardio", "Cardiology", "step1");
const misc = deck("misc", "Misc");
const decks = [cardio, misc, root, step1];

describe("buildDeckChoices", () => {
  it("labels decks with their full path and sorts by path", () => {
    const choices = buildDeckChoices(decks);
    expect(choices.map((choice) => choice.path)).toEqual([
      "Misc",
      "USMLE",
      "USMLE::Step1",
      "USMLE::Step1::Cardiology",
    ]);
    expect(choices.map((choice) => choice.deckId)).toEqual([
      "misc",
      "root",
      "step1",
      "cardio",
    ]);
  });
});

describe("filterDeckChoices", () => {
  const choices = buildDeckChoices(decks);

  it("matches any part of the full path, case-insensitively", () => {
    expect(filterDeckChoices(choices, "cardio").map((c) => c.deckId)).toEqual([
      "cardio",
    ]);
    expect(filterDeckChoices(choices, "USMLE::STEP1").map((c) => c.deckId)).toEqual(
      ["step1", "cardio"],
    );
  });

  it("returns every choice for a blank query", () => {
    expect(filterDeckChoices(choices, "   ")).toHaveLength(choices.length);
  });
});

describe("initialDeckIndex and clampHighlight", () => {
  const choices = buildDeckChoices(decks);

  it("finds the preferred deck and falls back to the first", () => {
    expect(initialDeckIndex(choices, "step1")).toBe(2);
    expect(initialDeckIndex(choices, "missing")).toBe(0);
    expect(initialDeckIndex(choices, null)).toBe(0);
  });

  it("clamps a highlight into the result range", () => {
    expect(clampHighlight(2, 4)).toBe(2);
    expect(clampHighlight(9, 4)).toBe(3);
    expect(clampHighlight(-3, 4)).toBe(0);
    expect(clampHighlight(0, 0)).toBe(0);
  });
});

describe("selectionDeckState", () => {
  it("returns a single current deck", () => {
    expect(selectionDeckState(["root"])).toEqual({
      currentDeckId: "root",
      mixed: false,
    });
    expect(selectionDeckState(["root", "root"])).toEqual({
      currentDeckId: "root",
      mixed: false,
    });
  });

  it("reports mixed decks without a current deck", () => {
    expect(selectionDeckState(["root", "step1"])).toEqual({
      currentDeckId: null,
      mixed: true,
    });
  });

  it("handles an empty selection", () => {
    expect(selectionDeckState([])).toEqual({
      currentDeckId: null,
      mixed: false,
    });
  });
});
