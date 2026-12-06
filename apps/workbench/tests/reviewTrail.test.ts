import { beforeEach, describe, expect, it } from "vitest";

import type { ReviewHistoryEntry } from "../src/panels/review/reviewPeekHistory";
import {
  clearReviewTrail,
  readReviewTrail,
  resetReviewTrails,
  writeReviewTrail,
} from "../src/panels/review/reviewTrailStore";

/** The store only uses the log id; the rest of the snapshot is not its job. */
function entry(id: string): ReviewHistoryEntry {
  return { id } as ReviewHistoryEntry;
}

describe("review trail store", () => {
  beforeEach(() => {
    resetReviewTrails();
  });

  it("keeps a pane's trail across a remount", () => {
    writeReviewTrail("review-1", [entry("a"), entry("b")]);

    expect(readReviewTrail("review-1").map((item) => item.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("keys trails by panel", () => {
    writeReviewTrail("review-1", [entry("a")]);

    expect(readReviewTrail("review-2")).toEqual([]);
  });

  it("does not hand out the stored array", () => {
    writeReviewTrail("review-1", [entry("a")]);

    readReviewTrail("review-1").push(entry("b"));

    expect(readReviewTrail("review-1").map((item) => item.id)).toEqual(["a"]);
  });

  it("drops an empty trail and clears one pane", () => {
    writeReviewTrail("review-1", [entry("a")]);
    writeReviewTrail("review-1", []);
    expect(readReviewTrail("review-1")).toEqual([]);

    writeReviewTrail("review-1", [entry("a")]);
    clearReviewTrail("review-1");
    expect(readReviewTrail("review-1")).toEqual([]);
  });

  it("resets every trail", () => {
    writeReviewTrail("review-1", [entry("a")]);
    writeReviewTrail("review-2", [entry("b")]);

    resetReviewTrails();

    expect(readReviewTrail("review-1")).toEqual([]);
    expect(readReviewTrail("review-2")).toEqual([]);
  });
});
