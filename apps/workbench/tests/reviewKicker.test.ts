import { describe, expect, it } from "vitest";

import {
  NOTE_TYPE_NAME_MAX,
  truncateNoteTypeName,
} from "../src/panels/review/reviewKicker";

describe("review kicker note-type truncation", () => {
  it("keeps short names and names at the cap unchanged", () => {
    expect(truncateNoteTypeName("Basic")).toBe("Basic");
    const exact = "A".repeat(NOTE_TYPE_NAME_MAX);
    expect(truncateNoteTypeName(exact)).toBe(exact);
  });

  it("caps longer names with an ellipsis inside the limit", () => {
    const longName = "BASIC WITH USER AND AI NOTE FIELD";
    expect(Array.from(longName).length).toBeGreaterThan(NOTE_TYPE_NAME_MAX);
    const shown = truncateNoteTypeName(longName);
    expect(Array.from(shown)).toHaveLength(NOTE_TYPE_NAME_MAX);
    expect(shown.endsWith("…")).toBe(true);
    expect(shown).not.toBe(longName);
    // The original stays available for the tooltip and accessible name.
    expect(longName).toBe("BASIC WITH USER AND AI NOTE FIELD");
  });

  it("does not split a surrogate pair and handles tiny caps", () => {
    const emoji = "Type 😀 ".repeat(8);
    const shown = truncateNoteTypeName(emoji, 10);
    expect(Array.from(shown)).toHaveLength(10);
    expect(shown).not.toContain("\uFFFD");
    expect(truncateNoteTypeName("Long", 1)).toBe("…");
    expect(truncateNoteTypeName("Long", 0)).toBe("");
  });
});
