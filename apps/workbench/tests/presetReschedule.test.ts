import type {
  PresetReschedulePreviewOut,
  PresetRescheduleReportOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  initialSnapshot,
  reportDetail,
  reportStatusLabel,
  skipBreakdown,
} from "../src/panels/deckOptions/presetReschedule";

function preview(
  overrides: Partial<PresetReschedulePreviewOut["counts"]> = {},
): PresetReschedulePreviewOut {
  return {
    preset_id: "preset-1",
    preset_version: 4,
    reschedule_on_change: true,
    counts: {
      active_review: 10,
      new: 2,
      learning: 1,
      suspended: 3,
      buried: 4,
      inactive: 5,
      review_scope: 17,
      total: 25,
      ...overrides,
    },
  };
}

function report(
  overrides: Partial<PresetRescheduleReportOut> = {},
): PresetRescheduleReportOut {
  return {
    preset_id: "preset-1",
    preset_version: 4,
    status: "completed",
    reason: null,
    eligible: 17,
    processed: 16,
    postponed: 8,
    advanced: 3,
    unchanged: 4,
    skipped: 1,
    failed: 0,
    message: null,
    ...overrides,
  };
}

describe("initialSnapshot", () => {
  it("starts at the run's page total", () => {
    const snapshot = initialSnapshot(preview());
    expect(snapshot.total).toBe(17);
    expect(snapshot.processed).toBe(0);
    expect(snapshot.phase).toBe("running");
    expect(snapshot.done).toBe(false);
  });
});

describe("reportStatusLabel", () => {
  it("names each terminal status", () => {
    expect(reportStatusLabel(report())).toBe("completed");
    expect(reportStatusLabel(report({ status: "cancelled" }))).toBe(
      "cancelled",
    );
    expect(reportStatusLabel(report({ status: "failed" }))).toBe("failed");
  });

  it("explains why a run stopped", () => {
    expect(
      reportStatusLabel(
        report({ status: "stopped", reason: "preset_changed" }),
      ),
    ).toBe("stopped — the preset changed");
    expect(
      reportStatusLabel(report({ status: "stopped", reason: "disabled" })),
    ).toBe("stopped — reschedule was turned off");
  });
});

describe("reportDetail", () => {
  it("lists processed counts and skips", () => {
    expect(reportDetail(report())).toBe(
      "16 of 17 cards · 8 postponed · 3 advanced · 4 unchanged · 1 skipped",
    );
  });

  it("adds failed cards only when present", () => {
    expect(reportDetail(report({ failed: 2 }))).toContain("2 failed");
    expect(reportDetail(report())).not.toContain("failed");
  });
});

describe("skipBreakdown", () => {
  it("counts every non-replayed category", () => {
    expect(skipBreakdown(preview())).toBe(
      " (10 not replayed: 2 new, 1 learning, 3 suspended, 4 buried)",
    );
  });

  it("is empty when nothing is skipped", () => {
    expect(
      skipBreakdown(
        preview({ new: 0, learning: 0, suspended: 0, buried: 0 }),
      ),
    ).toBe("");
  });
});
