import type {
  PresetOptimizationStatusOut,
  PresetOptionsOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  optimizationStatusLabel,
  presetOptionsSaveError,
} from "../src/panels/deckOptions/deckOptionsStatus";

function status(
  state: PresetOptimizationStatusOut["state"],
  reviewCount = 500,
): PresetOptimizationStatusOut {
  return {
    state,
    review_count: reviewCount,
    card_count: 40,
    preset_id: "preset-1",
    recommended: reviewCount >= 1000,
    last_optimized_at: null,
    last_review_count: null,
  };
}

function options(presetId: string): PresetOptionsOut {
  return { preset_id: presetId } as PresetOptionsOut;
}

describe("optimizationStatusLabel", () => {
  it("names each optimizer state", () => {
    expect(optimizationStatusLabel(status("due"))).toBe("Optimization is due");
    expect(optimizationStatusLabel(status("waiting"))).toBe(
      "Optimized recently; waiting for more reviews",
    );
  });

  it("counts the reviews still needed", () => {
    expect(optimizationStatusLabel(status("insufficient", 100))).toBe(
      "Needs 300 more reviews",
    );
    expect(optimizationStatusLabel(status("insufficient", 500))).toBe(
      "Needs 0 more reviews",
    );
  });

  it("does not claim an optimization when no status row exists", () => {
    expect(optimizationStatusLabel(null)).toBe("Not optimized yet");
    expect(optimizationStatusLabel(undefined)).toBe("Not optimized yet");
  });
});

describe("presetOptionsSaveError", () => {
  it("blocks saving before the options load", () => {
    expect(presetOptionsSaveError("preset-1", null)).toContain(
      "have not loaded yet",
    );
  });

  it("blocks options that belong to another preset", () => {
    expect(presetOptionsSaveError("preset-1", options("preset-2"))).toContain(
      "another preset",
    );
  });

  it("allows matching options", () => {
    expect(presetOptionsSaveError("preset-1", options("preset-1"))).toBeNull();
  });
});
