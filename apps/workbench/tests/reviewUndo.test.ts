import { describe, expect, it } from "vitest";

import {
  forcedItem,
  nextUndo,
  peekUndoHint,
  undoHint,
  type LastGrade,
  type PeekUndoEntry,
} from "../src/panels/review/undoModel";

const GRADE: LastGrade = {
  logId: "log-1",
  cardId: "card-1",
  rating: 3,
  sessionId: "session-1",
};

const LABELS = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };

describe("review undo model", () => {
  it("keeps a grade while its session is active", () => {
    expect(nextUndo(GRADE, "session-1")).toBe(GRADE);
  });

  it("retires a grade when a different session starts", () => {
    expect(nextUndo(GRADE, "session-2")).toBeNull();
  });

  it("keeps a grade when no session is active", () => {
    expect(nextUndo(GRADE, null)).toBe(GRADE);
    expect(nextUndo({ ...GRADE, sessionId: null }, null)?.logId).toBe("log-1");
  });

  it("retires a stream grade when a session starts", () => {
    expect(nextUndo({ ...GRADE, sessionId: null }, "session-1")).toBeNull();
  });

  it("has nothing to retire when no grade is held", () => {
    expect(nextUndo(null, "session-1")).toBeNull();
    expect(nextUndo(null, null)).toBeNull();
  });

  it("keeps a guest grade when a session starts or ends", () => {
    const guest = { ...GRADE, sessionId: null, guest: true };
    expect(nextUndo(guest, "session-1")).toBe(guest);
    expect(nextUndo(guest, null)).toBe(guest);
    expect(nextUndo(guest, "session-2")).toBe(guest);
  });

  it("labels the menu with the grade's rating", () => {
    expect(undoHint(GRADE, LABELS)).toBe("Good");
    expect(undoHint({ ...GRADE, rating: 1 }, LABELS)).toBe("Again");
    expect(undoHint(null, LABELS)).toBeNull();
    expect(undoHint({ ...GRADE, rating: 9 }, LABELS)).toBeNull();
  });

  it("finds the restored card in the current queue", () => {
    const items = [
      { card_id: "card-2" },
      { card_id: "card-1" },
    ] as never;
    expect(forcedItem(items, "card-1")).toBe(items[1]);
    expect(forcedItem(items, "card-3")).toBeNull();
    expect(forcedItem(items, null)).toBeNull();
    expect(forcedItem(null, "card-1")).toBeNull();
  });

  it("labels a past-card entry with its rating while it is the card's latest grade", () => {
    const first = trailEntry("log-1", "card-1");
    const other = trailEntry("log-2", "card-2");
    expect(peekUndoHint(first, [first, other], LABELS)).toBe("Good");
    expect(
      peekUndoHint({ ...first, rating: 1 }, [first, other], LABELS),
    ).toBe("Again");
  });

  it("disables past-card undo for Cram, guest batches, and superseded grades", () => {
    const first = trailEntry("log-1", "card-1");
    const other = trailEntry("log-2", "card-2");
    const again = trailEntry("log-3", "card-1");
    expect(
      peekUndoHint({ ...first, source: "cram" }, [first, other], LABELS),
    ).toBeNull();
    expect(
      peekUndoHint({ ...first, guest: true }, [first, other], LABELS),
    ).toBeNull();
    expect(peekUndoHint(first, [first, other, again], LABELS)).toBeNull();
    expect(peekUndoHint(null, [first], LABELS)).toBeNull();
    expect(peekUndoHint(first, [other], LABELS)).toBeNull();
    expect(peekUndoHint({ ...first, rating: 9 }, [first], LABELS)).toBeNull();
  });

  it("keeps a past grade undoable when a later Cram practice did not log a review", () => {
    const first = trailEntry("log-1", "card-1");
    const cram = trailEntry("cram-1", "card-1", "cram");
    expect(peekUndoHint(first, [first, cram], LABELS)).toBe("Good");
  });
});

function trailEntry(
  id: string,
  cardId: string,
  source = "stream",
): PeekUndoEntry {
  return { id, card: { cardId }, rating: 3, source };
}
