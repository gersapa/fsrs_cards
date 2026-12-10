import { describe, expect, it } from "vitest";

import {
  forcedItem,
  nextUndo,
  undoHint,
  type LastGrade,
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
});
