import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewHistoryEntry } from "../src/panels/review/reviewPeekHistory";
import {
  appendReviewTrail,
  clearReviewTrail,
  getReviewTrailSnapshot,
  readReviewTrail,
  resetReviewTrails,
  subscribeReviewTrail,
  writeReviewTrail,
} from "../src/shell/reviewTrailStore";

/** The store only uses the log id; the rest of the snapshot is not its job. */
function entry(id: string): ReviewHistoryEntry {
  return { id } as ReviewHistoryEntry;
}

function ids(trail: readonly ReviewHistoryEntry[]): string[] {
  return trail.map((item) => item.id);
}

describe("review trail store", () => {
  beforeEach(() => {
    resetReviewTrails();
  });

  it("keeps a pane's trail across a remount", () => {
    writeReviewTrail("review-1", [entry("a"), entry("b")]);

    expect(ids(readReviewTrail("review-1"))).toEqual(["a", "b"]);
  });

  it("keys trails by panel", () => {
    writeReviewTrail("review-1", [entry("a")]);

    expect(readReviewTrail("review-2")).toEqual([]);
  });

  it("does not hand out the stored array", () => {
    writeReviewTrail("review-1", [entry("a")]);

    readReviewTrail("review-1").push(entry("b"));

    expect(ids(readReviewTrail("review-1"))).toEqual(["a"]);
  });

  it("returns a stable snapshot reference between writes", () => {
    writeReviewTrail("review-1", [entry("a")]);
    const first = getReviewTrailSnapshot("review-1");
    expect(getReviewTrailSnapshot("review-1")).toBe(first);

    appendReviewTrail("review-1", entry("b"));
    const second = getReviewTrailSnapshot("review-1");
    expect(second).not.toBe(first);
    expect(ids(second)).toEqual(["a", "b"]);
  });

  it("appends oldest-first, ignores repeated ids, and caps the trail", () => {
    appendReviewTrail("review-1", entry("a"));
    appendReviewTrail("review-1", entry("b"));
    appendReviewTrail("review-1", entry("a"));
    expect(ids(getReviewTrailSnapshot("review-1"))).toEqual(["a", "b"]);

    for (let index = 0; index < 60; index += 1) {
      appendReviewTrail("review-1", entry(`cap-${index}`));
    }
    const capped = getReviewTrailSnapshot("review-1");
    expect(capped).toHaveLength(50);
    expect(capped[0]?.id).toBe("cap-10");
    expect(capped.at(-1)?.id).toBe("cap-59");
  });

  it("drops an empty trail and clears one pane", () => {
    writeReviewTrail("review-1", [entry("a")]);
    writeReviewTrail("review-1", []);
    expect(readReviewTrail("review-1")).toEqual([]);

    writeReviewTrail("review-1", [entry("a")]);
    clearReviewTrail("review-1");
    expect(readReviewTrail("review-1")).toEqual([]);
  });

  it("notifies subscribers on append, clear, and reset", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeReviewTrail("review-1", listener);

    appendReviewTrail("review-1", entry("a"));
    expect(listener).toHaveBeenCalledTimes(1);

    clearReviewTrail("review-1");
    expect(listener).toHaveBeenCalledTimes(2);

    writeReviewTrail("review-1", [entry("b")]);
    resetReviewTrails();
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    appendReviewTrail("review-1", entry("c"));
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("notifies only the pane whose trail changed", () => {
    const one = vi.fn();
    const two = vi.fn();
    subscribeReviewTrail("review-1", one);
    subscribeReviewTrail("review-2", two);

    appendReviewTrail("review-1", entry("a"));
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).not.toHaveBeenCalled();

    clearReviewTrail("review-2");
    expect(two).not.toHaveBeenCalled();
    writeReviewTrail("review-2", [entry("b")]);
    expect(two).toHaveBeenCalledTimes(1);
  });

  it("resets every trail", () => {
    writeReviewTrail("review-1", [entry("a")]);
    writeReviewTrail("review-2", [entry("b")]);

    resetReviewTrails();

    expect(readReviewTrail("review-1")).toEqual([]);
    expect(readReviewTrail("review-2")).toEqual([]);
  });
});
