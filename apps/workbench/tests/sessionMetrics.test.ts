import { describe, expect, it } from "vitest";

import {
  pendingStateCounts,
  sessionCoverage,
  sessionLimitRows,
  sessionModeLabel,
  sessionNote,
  sessionTargetRows,
} from "../src/shell/sessionMetrics";

function summary(overrides: Record<string, unknown> = {}) {
  return {
    mode: "normal",
    scope: {},
    settings: {},
    coverage: {},
    target_count: null,
    allow_ahead: false,
    status: "active",
    ...overrides,
  } as unknown as Parameters<typeof sessionLimitRows>[0];
}

describe("session metrics", () => {
  it("labels the session modes", () => {
    expect(sessionModeLabel("normal")).toBe("Session");
    expect(sessionModeLabel("filtered")).toBe("Filtered set");
    expect(sessionModeLabel("weighted")).toBe("Weighted set");
    expect(sessionModeLabel("other")).toBe("Session");
  });

  it("reads the new and review limits from settings", () => {
    expect(
      sessionLimitRows(summary({ settings: { new_limit: 20, review_limit: 100 } })),
    ).toEqual([
      { key: "new-limit", label: "New limit", value: "20" },
      { key: "review-limit", label: "Review limit", value: "100" },
    ]);
    expect(sessionLimitRows(summary({ settings: {} }))).toEqual([]);
  });

  it("reads the target and weighted coverage", () => {
    expect(sessionTargetRows(summary({ target_count: 30 }))).toEqual([
      { key: "target", label: "Target", value: "30 cards" },
    ]);
    const weighted = summary({
      target_count: 20,
      mode: "weighted",
      coverage: {
        requested_target: 20,
        effective_target: 18,
        allocated: 16,
        unallocated: 2,
        learning: 1,
        decks: [],
      },
    });
    expect(sessionCoverage(weighted)).not.toBeNull();
    expect(sessionTargetRows(weighted)).toEqual([
      { key: "target", label: "Target", value: "20 cards" },
      { key: "effective-target", label: "Effective target", value: "18" },
      { key: "allocated", label: "Allocated", value: "16" },
      { key: "unallocated", label: "Unallocated", value: "2" },
      { key: "learning-outside", label: "Learning outside", value: "1" },
    ]);
  });

  it("explains the allowance behavior per mode", () => {
    expect(sessionNote(summary({ mode: "filtered" }))).toContain("bypassed");
    expect(
      sessionNote(
        summary({
          mode: "weighted",
          coverage: {
            requested_target: 10,
            effective_target: 10,
            allocated: 10,
            unallocated: 0,
            decks: [],
          },
        }),
      ),
    ).toContain("Weighted set");
    expect(sessionNote(summary())).toBeNull();
  });

  it("counts pending items by card state", () => {
    const state = {
      items: [
        { status: "planned", state: 0 },
        { status: "planned", state: 1 },
        { status: "planned", state: 3 },
        { status: "planned", state: 2 },
        { status: "reviewed", state: 2 },
      ],
    } as unknown as Parameters<typeof pendingStateCounts>[0];
    expect(pendingStateCounts(state)).toEqual([
      { key: "pending-new", label: "New", value: 1, tone: "new" },
      { key: "pending-learning", label: "Learning", value: 2, tone: "learning" },
      { key: "pending-review", label: "Review", value: 1, tone: "review" },
    ]);
  });
});
