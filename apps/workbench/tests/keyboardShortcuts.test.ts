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
      "Cancel the repetition",
    ]);
    expect(review.entries.find((entry) => entry.action === "Bury card")?.keys).toBe(
      "Alt+B",
    );
    expect(review.entries.find((entry) => entry.action === "Rate Again")?.keys).toBe(
      "a",
    );
    expect(review.entries.every((entry) => entry.keys !== null)).toBe(true);
  });

  it("groups the menu actions as titled placeholder sections", () => {
    expect(sections.map((section) => section.id)).toEqual([
      "review",
      "card",
      "note",
      "deck-media",
      "assistant",
    ]);
    const card = sections.find((section) => section.id === "card")!;
    expect(card.title).toBe("Card actions");
    expect(card.entries.map((entry) => entry.action)).toContain("Delete card");
    expect(card.entries.every((entry) => entry.keys === null)).toBe(true);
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
