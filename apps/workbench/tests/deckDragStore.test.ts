import { beforeEach, describe, expect, it } from "vitest";

import {
  getDragState,
  resetDragState,
  setDragState,
} from "../src/shell/deckTree/deckDragStore";

describe("deck drag store", () => {
  beforeEach(() => {
    resetDragState();
  });

  it("merges patches into the current state", () => {
    setDragState({ draggingIds: new Set(["deck-1"]) });
    setDragState({ dropTarget: "root" });
    expect(getDragState().draggingIds.has("deck-1")).toBe(true);
    expect(getDragState().dropTarget).toBe("root");
  });

  it("resets every slice at once", () => {
    setDragState({
      draggingIds: new Set(["deck-1"]),
      dropTarget: "deck-2",
      insertTarget: { parentId: null, index: 1 },
    });
    resetDragState();
    const state = getDragState();
    expect(state.draggingIds.size).toBe(0);
    expect(state.dropTarget).toBeNull();
    expect(state.insertTarget).toBeNull();
  });

  it("reset is a no-op when state is already empty", () => {
    resetDragState();
    const empty = getDragState();
    resetDragState();
    expect(getDragState()).toBe(empty);
  });
});
