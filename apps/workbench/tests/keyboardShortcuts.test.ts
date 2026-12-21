import { describe, expect, it } from "vitest";

import { buildKeyboardShortcuts } from "../src/panels/settings/keyboardShortcuts";

describe("keyboard shortcuts model", () => {
  const sections = buildKeyboardShortcuts({ 1: "a", 2: "s", 3: "d", 4: "f" });

  it("lists the active review bindings with the configured rating keys", () => {
    const review = sections.find((section) => section.id === "review")!;
    expect(review.entries.map((entry) => entry.action)).toEqual([
      "Show answer",
      "Rate Again",
      "Rate Hard",
      "Rate Good",
      "Rate Easy",
      "Next card after a rating",
      "Bury card",
      "Copy card contents",
      "Focus mode",
      "Theater mode",
      "Scroll card to top",
      "Scroll card to bottom",
      "Scroll card a page up",
      "Scroll card a page down",
      "Review history",
      "Older graded card",
      "Newer graded card or return to current",
      "Flip past card side",
      "Review navigation",
    ]);
    expect(review.entries.find((entry) => entry.action === "Bury card")?.keys).toBe(
      "Alt+B",
    );
    expect(
      review.entries.find((entry) => entry.action === "Copy card contents")
        ?.keys,
    ).toBe("Alt+C");
    expect(review.entries.find((entry) => entry.action === "Focus mode")?.keys).toBe(
      "O",
    );
    expect(
      review.entries.find((entry) => entry.action === "Theater mode")?.keys,
    ).toBe("T");
    expect(
      review.entries.find((entry) => entry.action === "Review history")?.keys,
    ).toBe("Alt+H");
    expect(
      review.entries.find((entry) => entry.action === "Review navigation")?.keys,
    ).toBe("Escape");
    expect(
      review.entries.find((entry) => entry.action === "Older graded card")?.keys,
    ).toBe("Ctrl+← / Cmd+←");
    expect(
      review.entries.find(
        (entry) => entry.action === "Newer graded card or return to current",
      )?.keys,
    ).toBe("Ctrl+→ / Cmd+→");
    expect(review.entries.find((entry) => entry.action === "Rate Again")?.keys).toBe(
      "a",
    );
    expect(review.entries.every((entry) => entry.keys !== null)).toBe(true);
  });

  it("lists the global start-or-resume shortcut", () => {
    const overview = sections.find((section) => section.id === "overview")!;
    expect(overview.entries.map((entry) => entry.action)).toEqual([
      "Start or resume repetitions",
      "Study Now",
    ]);
    expect(overview.entries[0]?.keys).toBe("Ctrl+L / Cmd+L");
  });

  it("groups the menu actions as titled placeholder sections", () => {
    expect(sections.map((section) => section.id)).toEqual([
      "review",
      "capture",
      "editing",
      "card-tools",
      "overview",
      "card",
      "note",
      "deck-media",
      "assistant",
    ]);
    const editing = sections.find((section) => section.id === "editing")!;
    expect(editing.entries.map((entry) => entry.action)).toEqual([
      "Save the focused editor",
      "Close the focused editor or window",
    ]);
    expect(editing.entries[0]?.keys).toBe("Ctrl+S");
    expect(editing.entries[1]?.keys).toBe("Ctrl+W");
    const cardTools = sections.find((section) => section.id === "card-tools")!;
    expect(cardTools.title).toBe("Card tools");
    expect(
      Object.fromEntries(
        cardTools.entries.map((entry) => [entry.action, entry.keys]),
      ),
    ).toEqual({
      "Open the flag palette": "F",
      "Open Card properties": "P",
      "Open Card actions": "M",
      "Open card stats": "S",
    });
    expect(
      cardTools.entries.every((entry) => entry.note?.includes("Alt")),
    ).toBe(true);
    const overview = sections.find((section) => section.id === "overview")!;
    expect(
      overview.entries.find((entry) => entry.action === "Study Now")?.keys,
    ).toBe("Space / Enter");
    const card = sections.find((section) => section.id === "card")!;
    expect(card.title).toBe("Card actions");
    expect(card.entries.map((entry) => entry.action)).toContain("Delete card");
    expect(
      Object.fromEntries(
        card.entries
          .filter((entry) => entry.keys !== null)
          .map((entry) => [entry.action, entry.keys]),
      ),
    ).toEqual({ "Undo grade": "U", "Bury card": "B", Reschedule: "R" });
    expect(
      card.entries.find((entry) => entry.action === "Delete card")?.keys,
    ).toBeNull();
    // Editing the note is bound; burying the note stays unassigned.
    const note = sections.find((section) => section.id === "note")!;
    expect(note.entries.find((entry) => entry.action === "Edit note")?.keys).toBe("E");
    expect(note.entries.find((entry) => entry.action === "Bury note")?.keys).toBeNull();
    const deckMedia = sections.find((section) => section.id === "deck-media")!;
    expect(deckMedia.entries.map((entry) => entry.action)).toContain("Deck options");
    const assistant = sections.find((section) => section.id === "assistant")!;
    expect(assistant.entries.map((entry) => entry.action)).toContain(
      "Explain this card",
    );
  });
});
