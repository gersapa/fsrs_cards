import { beforeEach, describe, expect, it } from "vitest";

import {
  handOffStudyPresentation,
  readStudyPresentationMode,
  rememberStudyPresentationMode,
  resetStudyPresentation,
  subscribeStudyPresentation,
} from "../src/shell/studyPresentation";

describe("study presentation session", () => {
  beforeEach(() => {
    resetStudyPresentation();
  });

  it("defaults to normal for a panel that never switched", () => {
    expect(readStudyPresentationMode("review-1")).toBe("normal");
  });

  it("remembers the owning panel's mode and keeps other panels normal", () => {
    rememberStudyPresentationMode("review-1", "focus");

    expect(readStudyPresentationMode("review-1")).toBe("focus");
    expect(readStudyPresentationMode("review-2")).toBe("normal");
  });

  it("switches modes for the same owner", () => {
    rememberStudyPresentationMode("review-1", "focus");
    rememberStudyPresentationMode("review-1", "theater");

    expect(readStudyPresentationMode("review-1")).toBe("theater");
  });

  it("clears the owner when the presented panel returns to normal", () => {
    rememberStudyPresentationMode("review-1", "theater");
    rememberStudyPresentationMode("review-1", "normal");

    expect(readStudyPresentationMode("review-1")).toBe("normal");
  });

  it("hands the mode to the next panel without passing through normal", () => {
    let notifications = 0;
    const unsubscribe = subscribeStudyPresentation(() => {
      notifications += 1;
    });
    rememberStudyPresentationMode("review-1", "theater");
    notifications = 0;

    handOffStudyPresentation("overview-1", "theater");

    expect(readStudyPresentationMode("review-1")).toBe("normal");
    expect(readStudyPresentationMode("overview-1")).toBe("theater");
    expect(notifications).toBe(1);
    unsubscribe();
  });

  it("ignores a handoff after the mode was left or changed", () => {
    rememberStudyPresentationMode("review-1", "focus");
    handOffStudyPresentation("overview-1", "theater");
    expect(readStudyPresentationMode("review-1")).toBe("focus");
    expect(readStudyPresentationMode("overview-1")).toBe("normal");

    rememberStudyPresentationMode("review-1", "normal");
    handOffStudyPresentation("overview-1", "focus");
    expect(readStudyPresentationMode("overview-1")).toBe("normal");
  });

  it("hands a mode back from the summary to Review", () => {
    rememberStudyPresentationMode("overview-1", "focus");
    handOffStudyPresentation("review-2", "focus");

    expect(readStudyPresentationMode("overview-1")).toBe("normal");
    expect(readStudyPresentationMode("review-2")).toBe("focus");
  });
});
