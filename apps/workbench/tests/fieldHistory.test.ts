import { describe, expect, it } from "vitest";

import {
  commonPrefixLength,
  FieldHistory,
  FIELD_HISTORY_LIMIT,
  FIELD_TYPING_RUN_MS,
  restorePointFor,
} from "../src/noteEditor/fieldHistory";

describe("FieldHistory", () => {
  it("coalesces a typing run into one undo step", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.record({ front: "a" }, 1_100);
    history.record({ front: "ab" }, 1_200);

    expect(history.canUndo).toBe(true);
    expect(history.undo({ front: "abc" })).toEqual({ front: "" });
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
    expect(history.redo({ front: "" })).toEqual({ front: "abc" });
  });

  it("starts a new step after a pause", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.record(
      { front: "a" },
      1_000 + FIELD_TYPING_RUN_MS + 1,
    );

    expect(history.undo({ front: "ab" })).toEqual({ front: "a" });
    expect(history.undo({ front: "a" })).toEqual({ front: "" });
  });

  it("starts a new step at a toolbar boundary", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.record({ front: "a" }, 1_100, true);

    expect(history.undo({ front: "a[link]" })).toEqual({ front: "a" });
    expect(history.undo({ front: "a" })).toEqual({ front: "" });
  });

  it("starts a new step for typing immediately after a boundary", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.record({ front: "a" }, 1_050, true);
    history.record({ front: "a*" }, 1_100);

    expect(history.undo({ front: "a*b" })).toEqual({ front: "a*" });
    expect(history.undo({ front: "a*" })).toEqual({ front: "a" });
    expect(history.undo({ front: "a" })).toEqual({ front: "" });
  });

  it("clears the redo branch when a new edit arrives", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.undo({ front: "abc" });
    expect(history.canRedo).toBe(true);

    history.record({ front: "" }, 2_000, true);
    expect(history.canRedo).toBe(false);
  });

  it("does nothing at either end of the stack", () => {
    const history = new FieldHistory();
    expect(history.undo({ front: "" })).toBeNull();
    history.record({ front: "" }, 1_000);
    history.undo({ front: "x" });
    expect(history.undo({ front: "" })).toBeNull();
    expect(history.redo({ front: "" })).toEqual({ front: "x" });
    expect(history.redo({ front: "x" })).toBeNull();
  });

  it("resets both directions", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.undo({ front: "x" });
    history.reset();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });

  it("breakRun starts a new step within the run window", () => {
    const history = new FieldHistory();
    history.record({ front: "" }, 1_000);
    history.breakRun();
    history.record({ front: "a" }, 1_050);

    expect(history.undo({ front: "ab" })).toEqual({ front: "a" });
    expect(history.undo({ front: "a" })).toEqual({ front: "" });
  });

  it("evicts the oldest step at the history limit", () => {
    const history = new FieldHistory();
    for (let index = 0; index <= FIELD_HISTORY_LIMIT; index += 1) {
      history.record({ front: String(index) }, index * 1_000, true);
    }
    let current: Record<string, string> = {
      front: String(FIELD_HISTORY_LIMIT + 1),
    };
    let steps = 0;
    for (;;) {
      const restored = history.undo(current);
      if (restored === null) {
        break;
      }
      current = restored;
      steps += 1;
    }
    expect(steps).toBe(FIELD_HISTORY_LIMIT);
    expect(current).toEqual({ front: "1" });
  });
});

describe("restorePointFor", () => {
  it("finds the common prefix", () => {
    expect(commonPrefixLength("alpha beta", "alpha gamma")).toBe(6);
    expect(commonPrefixLength("", "abc")).toBe(0);
    expect(commonPrefixLength("same", "same")).toBe(4);
  });

  it("puts the caret at the end when one value is a prefix", () => {
    expect(
      restorePointFor({ front: "abc" }, { front: "" }, "front"),
    ).toEqual({ field: "front", caret: 0 });
    expect(
      restorePointFor({ front: "" }, { front: "abc" }, "front"),
    ).toEqual({ field: "front", caret: 3 });
  });

  it("puts the caret at the first difference for an insertion", () => {
    expect(
      restorePointFor(
        { front: "alpha **beta** gamma" },
        { front: "alpha beta gamma" },
        "front",
      ),
    ).toEqual({ field: "front", caret: 6 });
  });

  it("prefers the focused changed field, otherwise the first change", () => {
    expect(
      restorePointFor(
        { front: "a", back: "b" },
        { front: "x", back: "b" },
        "back",
      ),
    ).toEqual({ field: "front", caret: 0 });
    expect(
      restorePointFor(
        { front: "a", back: "b" },
        { front: "a", back: "y" },
        "back",
      ),
    ).toEqual({ field: "back", caret: 0 });
  });

  it("returns null when nothing changed", () => {
    expect(restorePointFor({ front: "a" }, { front: "a" }, "front")).toBeNull();
  });
});
