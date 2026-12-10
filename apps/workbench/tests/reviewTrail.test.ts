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

  it("keeps one shared app-session trail without a pane key", () => {
    writeReviewTrail([entry("a"), entry("b")]);

    expect(ids(readReviewTrail())).toEqual(["a", "b"]);
  });

  it("does not hand out the stored array", () => {
    writeReviewTrail([entry("a")]);

    readReviewTrail().push(entry("b"));

    expect(ids(readReviewTrail())).toEqual(["a"]);
  });

  it("returns a stable frozen snapshot reference between writes", () => {
    writeReviewTrail([entry("a")]);
    const first = getReviewTrailSnapshot();
    expect(getReviewTrailSnapshot()).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);

    appendReviewTrail(entry("b"));
    const second = getReviewTrailSnapshot();
    expect(second).not.toBe(first);
    expect(Object.isFrozen(second)).toBe(true);
    expect(ids(second)).toEqual(["a", "b"]);
  });

  it("appends oldest-first, ignores repeated ids, and caps at 100", () => {
    appendReviewTrail(entry("a"));
    appendReviewTrail(entry("b"));
    appendReviewTrail(entry("a"));
    expect(ids(getReviewTrailSnapshot())).toEqual(["a", "b"]);

    for (let index = 0; index < 102; index += 1) {
      appendReviewTrail(entry(`cap-${index}`));
    }
    const capped = getReviewTrailSnapshot();
    expect(capped).toHaveLength(100);
    expect(capped[0]?.id).toBe("cap-2");
    expect(capped.at(-1)?.id).toBe("cap-101");
  });

  it("clears with an empty write, the clear helper, and reset", () => {
    writeReviewTrail([entry("a")]);
    writeReviewTrail([]);
    expect(readReviewTrail()).toEqual([]);

    writeReviewTrail([entry("a")]);
    clearReviewTrail();
    expect(readReviewTrail()).toEqual([]);

    writeReviewTrail([entry("a")]);
    resetReviewTrails();
    expect(readReviewTrail()).toEqual([]);
  });

  it("notifies subscribers on append, clear, write, and reset", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeReviewTrail(listener);

    appendReviewTrail(entry("a"));
    expect(listener).toHaveBeenCalledTimes(1);

    clearReviewTrail();
    expect(listener).toHaveBeenCalledTimes(2);

    writeReviewTrail([entry("b")]);
    expect(listener).toHaveBeenCalledTimes(3);

    resetReviewTrails();
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    appendReviewTrail(entry("c"));
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("does not notify when clearing an already empty trail", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeReviewTrail(listener);

    clearReviewTrail();
    writeReviewTrail([]);

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("shares one listener set across every Review pane", () => {
    const one = vi.fn();
    const two = vi.fn();
    const stopOne = subscribeReviewTrail(one);
    const stopTwo = subscribeReviewTrail(two);

    appendReviewTrail(entry("a"));
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(1);

    stopOne();
    appendReviewTrail(entry("b"));
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(2);

    stopTwo();
  });
});
