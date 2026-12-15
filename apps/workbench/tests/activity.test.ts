import { describe, expect, it } from "vitest";

import { resolveActivityClick } from "../src/shell/activity";
import { ACTIVITY_TITLE } from "../src/shell/activities";
import { ACTIVITY_IDS } from "../src/shell/layout/schema";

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
    expect(resolveActivityClick("decks", true, "statistics")).toEqual({
      kind: "select",
      activity: "statistics",
    });
  });

  it("collapses the sidebar when the active icon is clicked while open", () => {
    expect(resolveActivityClick("browse", true, "browse")).toEqual({
      kind: "collapse",
    });
    expect(resolveActivityClick("decks", true, "decks")).toEqual({
      kind: "collapse",
    });
  });

  it("reopens the same area after the sidebar was collapsed", () => {
    expect(resolveActivityClick("decks", false, "decks")).toEqual({
      kind: "select",
      activity: "decks",
    });
  });
});

describe("Documents activity", () => {
  it("is listed in the workbench activities with a title", () => {
    expect(ACTIVITY_IDS).toContain("documents");
    expect(ACTIVITY_TITLE.documents).toBe("Documents");
  });
});
