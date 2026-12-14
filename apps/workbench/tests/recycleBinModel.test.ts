import { describe, expect, it } from "vitest";

import type { RecycleBinEntryOut } from "@fsrs-cards/api-client";

import {
  binActions,
  blockedLabel,
  emptyConfirmation,
  entryKey,
  kindLabel,
  pruneSelection,
  purgeConfirmation,
  selectedEntries,
} from "../src/panels/recycle-bin/recycleBinModel";

function entry(
  overrides: Partial<RecycleBinEntryOut> &
    Pick<RecycleBinEntryOut, "kind" | "id">,
): RecycleBinEntryOut {
  return {
    kind: overrides.kind,
    id: overrides.id,
    note_id: overrides.note_id ?? "note-1",
    card_id: overrides.card_id ?? null,
    card_definition_id: overrides.card_definition_id ?? null,
    title: overrides.title ?? "Title",
    deck_id: overrides.deck_id ?? "deck-1",
    deck_path: overrides.deck_path ?? "Default",
    note_type_name: overrides.note_type_name ?? "Basic",
    template_name: overrides.template_name ?? null,
    card_count: overrides.card_count ?? 1,
    deleted_at: overrides.deleted_at ?? "2026-11-18T10:00:00Z",
    blocked_reason: overrides.blocked_reason ?? null,
  };
}

const note = entry({ kind: "note", id: "note-1" });
const card = entry({
  kind: "card",
  id: "definition-1",
  card_id: "card-1",
  card_definition_id: "definition-1",
  template_name: "Card 1",
});
const blocked = entry({
  kind: "card",
  id: "definition-2",
  blocked_reason: "template_removed",
});

describe("recycle bin model", () => {
  it("keys entries by kind and id and preserves selection order", () => {
    expect(entryKey(note)).toBe("note:note-1");
    expect(entryKey(card)).toBe("card:definition-1");
    expect(
      selectedEntries([note, card], ["card:definition-1", "note:note-1"]),
    ).toEqual([note, card]);
  });

  it("separates restorable and purgeable selections", () => {
    const actions = binActions([note, card, blocked], [
      entryKey(note),
      entryKey(card),
      entryKey(blocked),
    ]);
    expect(actions.noteIds).toEqual([note.id]);
    expect(actions.cardIds).toEqual([card.id, blocked.id]);
    expect(actions.restoreNoteIds).toEqual([note.id]);
    expect(actions.restoreCardIds).toEqual([card.id]);
    expect(actions.blockedCount).toBe(1);
    expect(actions.canRestore).toBe(true);
    expect(actions.canPurge).toBe(true);
  });

  it("cannot restore when every selected entry is blocked", () => {
    const actions = binActions([blocked], [entryKey(blocked)]);
    expect(actions.canRestore).toBe(false);
    expect(actions.canPurge).toBe(true);
  });

  it("writes explicit review-history warnings", () => {
    expect(purgeConfirmation(2, 3)).toMatchObject({
      title: "Delete permanently?",
      confirmLabel: "Delete permanently",
    });
    expect(purgeConfirmation(2, 3).message).toContain("2 notes and 3 cards");
    expect(purgeConfirmation(2, 3).message).toContain("review history");
    expect(emptyConfirmation(1, 0).message).toContain("1 note");
    expect(emptyConfirmation(0, 0).message).toContain("every item");
  });

  it("explains blocked restores and prunes stale selection", () => {
    expect(blockedLabel("deck_deleted")).toContain("deck was deleted");
    expect(blockedLabel("template_removed")).toContain("card type was removed");
    expect(blockedLabel("note_deleted")).toContain("note is still");
    expect(blockedLabel("card_exists")).toContain("already has a card");
    expect(blockedLabel(null)).toBeNull();
    expect(pruneSelection([note], [entryKey(note), entryKey(card)])).toEqual([
      entryKey(note),
    ]);
  });

  it("keeps documents restorable and counted", () => {
    const document = entry({
      kind: "document",
      id: "doc-1",
      note_id: null,
      deck_id: null,
      deck_path: null,
      note_type_name: null,
      card_count: 0,
    });
    const actions = binActions([document], [entryKey(document)]);
    expect(actions.documentIds).toEqual(["doc-1"]);
    expect(actions.restoreDocumentIds).toEqual(["doc-1"]);
    expect(actions.canRestore).toBe(true);
    expect(kindLabel(document.kind)).toBe("Document");
    expect(purgeConfirmation(1, 2, 1).message).toContain(
      "1 note, 2 cards, and 1 document",
    );
  });
});
