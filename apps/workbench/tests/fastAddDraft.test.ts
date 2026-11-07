import { beforeEach, describe, expect, it } from "vitest";

import {
  clearFastAddDraft,
  loadFastAddDraft,
  resetFastAddDrafts,
  saveFastAddDraft,
} from "../src/shell/fastAdd/fastAddDraft";

const draft = {
  question: "Q",
  answer: "",
  tagsText: "",
  deckId: "deck-1",
};

describe("Fast Add drafts", () => {
  beforeEach(() => {
    resetFastAddDrafts();
  });

  it("isolates drafts by profile", () => {
    saveFastAddDraft("user-a", draft);
    expect(loadFastAddDraft("user-a")).toEqual(draft);
    expect(loadFastAddDraft("user-b")).toBeNull();
  });

  it("clears a draft without touching other profiles", () => {
    saveFastAddDraft("user-a", draft);
    saveFastAddDraft("user-b", { ...draft, question: "Other" });
    clearFastAddDraft("user-a");
    expect(loadFastAddDraft("user-a")).toBeNull();
    expect(loadFastAddDraft("user-b")?.question).toBe("Other");
  });

  it("returns a copy so callers cannot mutate the store", () => {
    saveFastAddDraft("user-a", draft);
    const loaded = loadFastAddDraft("user-a");
    loaded!.question = "Changed";
    expect(loadFastAddDraft("user-a")?.question).toBe("Q");
  });
});
