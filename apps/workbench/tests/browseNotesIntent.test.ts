import { describe, expect, it } from "vitest";

import {
  setPendingBrowseNotesIntent,
  takePendingBrowseNotesIntent,
} from "../src/shell/browseNotesIntent";

describe("browse notes intent", () => {
  it("hands a note-ID request over once", () => {
    setPendingBrowseNotesIntent({
      noteIds: ["note-a", "note-b"],
      total: 240,
    });
    expect(takePendingBrowseNotesIntent()).toEqual({
      noteIds: ["note-a", "note-b"],
      total: 240,
    });
    expect(takePendingBrowseNotesIntent()).toBeNull();
  });

  it("copies the note list so a later mutation cannot leak", () => {
    const noteIds = ["note-a"];
    setPendingBrowseNotesIntent({ noteIds, total: 1 });
    noteIds.push("note-b");
    expect(takePendingBrowseNotesIntent()?.noteIds).toEqual(["note-a"]);
  });
});
