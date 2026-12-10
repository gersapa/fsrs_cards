import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearPendingGuestBatch,
  setPendingGuestBatch,
  startGuestBatch,
  takePendingGuestBatch,
} from "../src/shell/guestBatch";
import type { GuestBatchRequest } from "../src/shell/guestReview";

const request: GuestBatchRequest = {
  cardIds: ["card-1", "card-2"],
  mode: "forced",
  label: "2 cards",
};

describe("pending guest batch", () => {
  beforeEach(() => {
    clearPendingGuestBatch();
  });

  it("stores, takes once, and clears", () => {
    expect(takePendingGuestBatch()).toBeNull();
    setPendingGuestBatch(request);
    expect(takePendingGuestBatch()).toEqual(request);
    expect(takePendingGuestBatch()).toBeNull();
    setPendingGuestBatch(request);
    clearPendingGuestBatch();
    expect(takePendingGuestBatch()).toBeNull();
  });
});

describe("startGuestBatch", () => {
  beforeEach(() => {
    clearPendingGuestBatch();
  });

  it("stores and dispatches an ID-only request before any close", () => {
    const dispatch = vi.fn();
    const focus = vi.fn();
    startGuestBatch(request, "review-1", dispatch, focus);

    expect(focus).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      panelId: "review-1",
      cardIds: ["card-1", "card-2"],
      mode: "forced",
      label: "2 cards",
    });
    // The pane consumes the same request from the pending store.
    expect(takePendingGuestBatch()).toEqual(request);
  });

  it("omits an absent label from the event payload", () => {
    const dispatch = vi.fn();
    startGuestBatch(
      { cardIds: ["card-1"], mode: "auto" },
      "review-1",
      dispatch,
      vi.fn(),
    );
    expect(dispatch).toHaveBeenCalledWith({
      panelId: "review-1",
      cardIds: ["card-1"],
      mode: "auto",
    });
  });

  it("focuses Review and keeps the request pending without a target", () => {
    const dispatch = vi.fn();
    const focus = vi.fn();
    startGuestBatch(request, null, dispatch, focus);

    expect(dispatch).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(takePendingGuestBatch()).toEqual(request);
  });

  it("copies the id list rather than sharing the caller's array", () => {
    const dispatch = vi.fn();
    const cardIds = ["card-1"];
    startGuestBatch(
      { cardIds, mode: "standard" },
      "review-1",
      dispatch,
      vi.fn(),
    );
    cardIds.push("card-2");
    expect(dispatch.mock.calls[0]?.[0].cardIds).toEqual(["card-1"]);
    expect(takePendingGuestBatch()?.cardIds).toEqual(["card-1"]);
  });
});
