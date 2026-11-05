import { describe, expect, it } from "vitest";

import { buildTurnContent, normalizeConversations } from "../src/shell/assistant";
import {
  MAX_CONTEXT_NOTES,
  MAX_CONTEXT_SNAPSHOT_CHARS,
  buildAssistantContextBlock,
  contextSummary,
  formatNoteSnapshot,
  normalizeAssistantContext,
} from "../src/shell/assistantContext";

describe("normalizeAssistantContext", () => {
  it("keeps a review card context and drops an empty snapshot", () => {
    expect(
      normalizeAssistantContext({
        kind: "review_card",
        noteId: "note-1",
        cardId: "card-1",
        deckId: "deck-1",
        label: "Basic · Forward",
        snapshot: "  ",
      }),
    ).toEqual({
      kind: "review_card",
      noteId: "note-1",
      cardId: "card-1",
      deckId: "deck-1",
      label: "Basic · Forward",
    });
  });

  it("rejects a review card without its note or card id", () => {
    expect(
      normalizeAssistantContext({
        kind: "review_card",
        noteId: "",
        cardId: "card-1",
        label: "Basic",
      }),
    ).toBeNull();
    expect(
      normalizeAssistantContext({
        kind: "review_card",
        noteId: "note-1",
        cardId: "",
        label: "Basic",
      }),
    ).toBeNull();
  });

  it("caps the snapshot", () => {
    const context = normalizeAssistantContext({
      kind: "review_card",
      noteId: "note-1",
      cardId: "card-1",
      deckId: null,
      label: "Basic",
      snapshot: "x".repeat(20_000),
    });
    expect(context?.kind).toBe("review_card");
    if (context?.kind === "review_card") {
      expect(context.snapshot?.length).toBe(MAX_CONTEXT_SNAPSHOT_CHARS);
    }
  });

  it("dedupes and caps a browse selection", () => {
    const noteIds = Array.from(
      { length: MAX_CONTEXT_NOTES + 10 },
      (_, index) => `note-${index}`,
    );
    const context = normalizeAssistantContext({
      kind: "browse_selection",
      noteIds: [...noteIds, "note-0", "note-0"],
      query: "tag:cardio",
      label: "60 selected cards",
    });
    expect(context?.kind).toBe("browse_selection");
    if (context?.kind === "browse_selection") {
      expect(context.noteIds).toHaveLength(MAX_CONTEXT_NOTES);
      expect(context.noteIds[0]).toBe("note-0");
      expect(context.noteIds.at(-1)).toBe(`note-${MAX_CONTEXT_NOTES - 1}`);
    }
  });

  it("accepts a query-only filter selection", () => {
    expect(
      normalizeAssistantContext({
        kind: "browse_selection",
        noteIds: [],
        query: " tag:biology ",
        label: "Filter: tag:biology",
      }),
    ).toEqual({
      kind: "browse_selection",
      noteIds: [],
      query: "tag:biology",
      label: "Filter: tag:biology",
    });
  });

  it("rejects an empty or unknown context", () => {
    expect(
      normalizeAssistantContext({
        kind: "browse_selection",
        noteIds: [],
        query: "",
        label: "0 selected",
      }),
    ).toBeNull();
    expect(normalizeAssistantContext({ kind: "other" })).toBeNull();
    expect(normalizeAssistantContext(null)).toBeNull();
  });
});

describe("context rendering", () => {
  it("labels and summarizes a review card", () => {
    const context = {
      kind: "review_card" as const,
      noteId: "note-1",
      cardId: "card-1",
      deckId: "deck-1",
      label: "Basic · Forward",
      snapshot: "front: What is 2 + 2?\nback: 4",
    };
    expect(contextSummary(context)).toBe("Current card: Basic · Forward");
    expect(buildAssistantContextBlock(context)).toContain(
      "--- Attached context: current card ---",
    );
    expect(buildAssistantContextBlock(context)).toContain("Note ID: note-1");
    expect(buildAssistantContextBlock(context)).toContain("Card ID: card-1");
    expect(buildAssistantContextBlock(context)).toContain("Deck ID: deck-1");
    expect(buildAssistantContextBlock(context)).toContain("Snapshot:");
    expect(buildAssistantContextBlock(context)).toContain("front: What is 2 + 2?");
  });

  it("renders a browse selection with its query", () => {
    const block = buildAssistantContextBlock({
      kind: "browse_selection",
      noteIds: ["note-1", "note-2"],
      query: "tag:cardio",
      label: "2 selected cards",
    });
    expect(block).toContain("Selected notes: 2");
    expect(block).toContain("Note IDs: note-1, note-2");
    expect(block).toContain("Active filter: tag:cardio");
  });

  it("bounds a note snapshot by field and total length", () => {
    const snapshot = formatNoteSnapshot({
      fields: {
        front: "a".repeat(10_000),
        back: "b".repeat(10_000),
        empty: "   ",
      },
      tags: ["cardio"],
      deck_id: "deck-1",
    });
    expect(snapshot).toContain("Tags: cardio");
    expect(snapshot).toContain("Deck ID: deck-1");
    expect(snapshot.length).toBeLessThanOrEqual(MAX_CONTEXT_SNAPSHOT_CHARS);
    expect(snapshot).not.toContain("empty:");
  });
});

describe("conversation context", () => {
  it("sends context before attachments", () => {
    const content = buildTurnContent({
      role: "user",
      content: "Explain",
      context: {
        kind: "review_card",
        noteId: "note-1",
        cardId: "card-1",
        deckId: null,
        label: "Basic · Forward",
        snapshot: "front: What is 2 + 2?",
      },
      attachments: [{ id: "f1", name: "notes.md", content: "# Notes" }],
    });
    const contextAt = content.indexOf("--- Attached context");
    const fileAt = content.indexOf("--- Attached file");
    expect(contextAt).toBeGreaterThan(-1);
    expect(fileAt).toBeGreaterThan(contextAt);
  });

  it("preserves context across a storage round trip", () => {
    const conversations = normalizeConversations([
      {
        id: "chat-1",
        title: "Explain",
        createdAt: "2026-11-04T00:00:00.000Z",
        updatedAt: "2026-11-04T00:00:00.000Z",
        pinned: false,
        archived: false,
        messages: [
          {
            role: "user",
            content: "Explain",
            context: {
              kind: "review_card",
              noteId: "note-1",
              cardId: "card-1",
              deckId: "deck-1",
              label: "Basic · Forward",
              snapshot: "front: What is 2 + 2?",
            },
          },
        ],
      },
    ]);
    expect(conversations[0]?.messages[0]?.context).toEqual({
      kind: "review_card",
      noteId: "note-1",
      cardId: "card-1",
      deckId: "deck-1",
      label: "Basic · Forward",
      snapshot: "front: What is 2 + 2?",
    });
  });

  it("drops malformed context without dropping the turn", () => {
    const conversations = normalizeConversations([
      {
        id: "chat-1",
        title: "Explain",
        createdAt: "2026-11-04T00:00:00.000Z",
        updatedAt: "2026-11-04T00:00:00.000Z",
        pinned: false,
        archived: false,
        messages: [
          {
            role: "user",
            content: "Explain",
            context: { kind: "review_card", noteId: "", cardId: "" },
          },
        ],
      },
    ]);
    expect(conversations[0]?.messages[0]?.content).toBe("Explain");
    expect(conversations[0]?.messages[0]?.context).toBeUndefined();
  });
});
