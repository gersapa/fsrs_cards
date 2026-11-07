import { describe, expect, it } from "vitest";

import { resolveActivityClick } from "../src/shell/activity";

describe("resolveActivityClick", () => {
  it("selects the clicked area when the sidebar is closed", () => {
    expect(resolveActivityClick("home", false, "browse")).toEqual({
      kind: "select",
      activity: "browse",
    });
    expect(resolveActivityClick("home", false, "home")).toEqual({
      kind: "select",
      activity: "home",
    });
  });

  it("switches areas while keeping the sidebar open", () => {
    expect(resolveActivityClick("home", true, "browse")).toEqual({
      kind: "select",
      activity: "browse",
    });
    expect(resolveActivityClick("planner", true, "statistics")).toEqual({
      kind: "select",
      activity: "statistics",
    });
  });

  it("collapses the sidebar when the active icon is clicked while open", () => {
    expect(resolveActivityClick("browse", true, "browse")).toEqual({
      kind: "collapse",
    });
    expect(resolveActivityClick("planner", true, "planner")).toEqual({
      kind: "collapse",
    });
  });

  it("reopens the same area after the sidebar was collapsed", () => {
    expect(resolveActivityClick("planner", false, "planner")).toEqual({
      kind: "select",
      activity: "planner",
    });
  });
});
