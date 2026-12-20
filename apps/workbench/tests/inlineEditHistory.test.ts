import { describe, expect, it } from "vitest";

import {
  caretOffsetAfterDelete,
  InlineEditHistory,
} from "../src/noteTypes/inlineEditHistory";

describe("InlineEditHistory", () => {
  it("groups consecutive typing and deletion within the window", () => {
    let now = 1000;
    const history = new InlineEditHistory({ now: () => now });
    history.push({
      kind: "type",
      field: "Front",
      before: "cat",
      after: "cats",
      renderedBefore: "cat",
      renderedAfter: "cats",
      caretBefore: 3,
      caretAfter: 4,
    });
    now = 1200;
    history.push({
      kind: "type",
      field: "Front",
      before: "cats",
      after: "cats ",
      renderedBefore: "cats",
      renderedAfter: "cats ",
      caretBefore: 4,
      caretAfter: 5,
    });
    expect(history.size).toBe(1);
    history.push({
      kind: "backspace",
      field: "Front",
      before: "cats ",
      after: "cats",
    });
    expect(history.size).toBe(2);

    now = 5000;
    history.push({
      kind: "type",
      field: "Front",
      before: "cats",
      after: "cats!",
    });
    expect(history.size).toBe(3);
  });

  it("undoes and redoes multiple entries and clears redo on a new edit", () => {
    let now = 0;
    const history = new InlineEditHistory({ now: () => now });
    history.push({
      kind: "type",
      field: "Front",
      before: "a",
      after: "ab",
      renderedBefore: "a",
      renderedAfter: "ab",
      caretBefore: 1,
      caretAfter: 2,
    });
    now = 1000;
    history.push({
      kind: "word",
      field: "Front",
      before: "ab",
      after: "a",
      renderedBefore: "ab",
      renderedAfter: "a",
      caretBefore: 2,
      caretAfter: 1,
    });
    now = 2000;
    history.push({
      kind: "insert",
      field: "Front",
      before: "a",
      after: "a↑",
      renderedBefore: "a",
      renderedAfter: "a↑",
    });
    expect(history.canUndo).toBe(true);
    expect(history.undo()?.kind).toBe("insert");
    expect(history.undo()?.kind).toBe("word");
    expect(history.canRedo).toBe(true);
    expect(history.redo()?.after).toBe("a");
    expect(history.undo()?.before).toBe("ab");

    history.push({
      kind: "replace",
      before: "ab",
      after: "x",
    });
    expect(history.canRedo).toBe(false);
    expect(history.size).toBe(2);
    expect(history.position).toBe(2);
  });

  it("caps retained entries at the limit", () => {
    let now = 0;
    const history = new InlineEditHistory({ limit: 2, now: () => now });
    for (const [before, after] of [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
    ] as const) {
      now += 1000;
      history.push({ kind: "format", before, after });
    }
    expect(history.size).toBe(2);
    expect(history.undo()?.before).toBe("c");
    expect(history.undo()?.before).toBe("b");
    expect(history.undo()).toBeNull();
  });

  it("computes the caret offset after deleting a range", () => {
    expect(caretOffsetAfterDelete(5, 4, 5)).toBe(4);
    expect(caretOffsetAfterDelete(5, 5, 8)).toBe(5);
    expect(caretOffsetAfterDelete(6, 4, 5)).toBe(5);
    expect(caretOffsetAfterDelete(3, 4, 5)).toBe(3);
  });
});
