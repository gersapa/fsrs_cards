import { beforeEach, describe, expect, it } from "vitest";

import {
  requestReviewResume,
  resetReviewResume,
  takeReviewResume,
} from "../src/shell/reviewResume";

describe("review resume requests", () => {
  beforeEach(() => {
    resetReviewResume();
  });

  it("is consumed once, by the requested pane only", () => {
    requestReviewResume("review-1");

    expect(takeReviewResume("review-2")).toBe(false);
    expect(takeReviewResume("review-1")).toBe(true);
    expect(takeReviewResume("review-1")).toBe(false);
  });
});
