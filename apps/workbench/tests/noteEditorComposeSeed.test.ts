import { afterEach, describe, expect, it } from "vitest";

import {
  clearNoteEditorComposeSeed,
  primeNoteEditorCompose,
  readNoteEditorComposeSeed,
  resetNoteEditorComposeSeeds,
} from "../src/shell/noteEditorComposeSeed";

afterEach(() => {
  resetNoteEditorComposeSeeds();
});

describe("note editor compose seed", () => {
  it("returns the draft for its token and clears it on demand", () => {
    const token = primeNoteEditorCompose({
      typeKey: "basic",
      deckId: "deck-1",
      fields: { front: "Question", back: "Answer" },
      tags: ["one"],
    });

    const seed = readNoteEditorComposeSeed(token);
    expect(seed).toEqual({
      typeKey: "basic",
      deckId: "deck-1",
      fields: { front: "Question", back: "Answer" },
      tags: ["one"],
    });

    // Reading hands out a copy, so the editor cannot mutate the pending seed.
    if (seed) {
      seed.fields.front = "Changed";
      seed.tags.push("two");
    }
    expect(readNoteEditorComposeSeed(token)?.fields.front).toBe("Question");

    clearNoteEditorComposeSeed(token);
    expect(readNoteEditorComposeSeed(token)).toBeNull();
  });

  it("ignores another token", () => {
    primeNoteEditorCompose({
      typeKey: "basic",
      deckId: "",
      fields: {},
      tags: [],
    });
    expect(readNoteEditorComposeSeed("not-the-token")).toBeNull();
  });
});
