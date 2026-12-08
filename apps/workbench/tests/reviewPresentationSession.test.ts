import { beforeEach, describe, expect, it } from "vitest";

import {
  readReviewPresentationMode,
  rememberReviewPresentationMode,
  resetReviewPresentationSession,
} from "../src/panels/review/reviewPresentationSession";

describe("review presentation session", () => {
  beforeEach(() => {
    resetReviewPresentationSession();
  });

  it("defaults to normal for a pane that never switched", () => {
    expect(readReviewPresentationMode("review-1")).toBe("normal");
  });

  it("remembers a pane's mode and keeps panes apart", () => {
    rememberReviewPresentationMode("review-1", "focus");
    rememberReviewPresentationMode("review-2", "theater");

    expect(readReviewPresentationMode("review-1")).toBe("focus");
    expect(readReviewPresentationMode("review-2")).toBe("theater");
    expect(readReviewPresentationMode("review-3")).toBe("normal");
  });

  it("switches modes for the same pane", () => {
    rememberReviewPresentationMode("review-1", "focus");
    rememberReviewPresentationMode("review-1", "theater");

    expect(readReviewPresentationMode("review-1")).toBe("theater");
  });

  it("clears the entry when the pane returns to normal", () => {
    rememberReviewPresentationMode("review-1", "theater");
    rememberReviewPresentationMode("review-1", "normal");

    expect(readReviewPresentationMode("review-1")).toBe("normal");
  });
});
