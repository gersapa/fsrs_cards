import { describe, expect, it } from "vitest";

import { resolveActivityClick } from "../src/shell/activity";

describe("resolveActivityClick", () => {
  it("opens the clicked area when the sidebar is closed", () => {
    expect(resolveActivityClick("home", false, "library")).toEqual({
      kind: "select",
      activity: "library",
    });
    expect(resolveActivityClick("home", false, "home")).toEqual({
      kind: "select",
      activity: "home",
    });
  });

  it("switches areas while keeping the sidebar open", () => {
    expect(resolveActivityClick("home", true, "library")).toEqual({
      kind: "select",
      activity: "library",
    });
    expect(resolveActivityClick("planner", true, "statistics")).toEqual({
      kind: "select",
      activity: "statistics",
    });
  });

  it("closes the sidebar when the active icon is clicked while open", () => {
    expect(resolveActivityClick("library", true, "library")).toEqual({
      kind: "close",
    });
    expect(resolveActivityClick("planner", true, "planner")).toEqual({
      kind: "close",
    });
  });

  it("reopens the same area after the sidebar was closed", () => {
    expect(resolveActivityClick("planner", false, "planner")).toEqual({
      kind: "select",
      activity: "planner",
    });
  });
});
