import { beforeEach, describe, expect, it } from "vitest";

import type {
  ReviewStreamOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";

import type { ReviewCardView } from "../src/shell/reviewCard";
import {
  clearReviewEditorReturn,
  peekReviewEditorReturn,
  planReviewEditorReturn,
  rememberReviewEditorReturn,
  resetReviewEditorReturns,
  takeReviewEditorReturn,
  type PendingAdvance,
  type ReviewEditorReturn,
} from "../src/shell/reviewEditorReturn";

const STAMP = "2026-12-09T12:00:00Z";

function card(cardId: string, noteId = `note-${cardId}`): ReviewCardView {
  return {
    cardId,
    presetId: "preset-1",
    state: 2,
    due: STAMP,
    reps: 1,
    lapses: 0,
    stability: 1,
    difficulty: 5,
    importanceTier: "b",
    importanceValue: 50,
    content: {
      note_id: noteId,
      note_type_name: "Basic",
      template_name: "Card 1",
      front: `front ${cardId}`,
      answer: `answer ${cardId}`,
    } as unknown as ReviewCardView["content"],
    itemId: null,
    originalDue: null,
  };
}

function stored(cardId: string, pending: PendingAdvance | null = null): ReviewEditorReturn {
  return {
    cardId,
    displayKey: `stream:${cardId}:2:1:${STAMP}`,
    item: card(cardId),
    pending,
    revealed: false,
    selectedOptionIds: [],
    typedInput: "",
    typedInputs: {},
    presentation: null,
    frozenMs: null,
    adHoc: null,
    cram: null,
    guest: null,
    peek: null,
  };
}

function sessionItem(
  cardId: string,
  itemId = `item-${cardId}`,
): SessionItemOut {
  return {
    item_id: itemId,
    card_id: cardId,
    preset_id: "preset-1",
    state: 2,
    due: STAMP,
    reps: 2,
    lapses: 0,
    stability: 1,
    difficulty: 5,
    original_due: STAMP,
    content: {
      note_id: `note-${cardId}`,
    } as unknown as SessionItemOut["content"],
    status: "planned",
  } as unknown as SessionItemOut;
}

function session(
  sessionId: string,
  status: "active" | "ended",
  items: SessionItemOut[],
  nextItemId: string | null,
): SessionStateOut {
  return {
    session: {
      session_id: sessionId,
      status,
    },
    counts: { planned: items.length, reviewed: 0, skipped: 0, remaining: items.length },
    items,
    next_item_id: nextItemId,
  } as unknown as SessionStateOut;
}

function stream(items: string[]): ReviewStreamOut {
  return {
    as_of: STAMP,
    counts: { learning: 0, review: items.length, new: 0, total: items.length },
    items: items.map((cardId) => ({
      card_id: cardId,
      preset_id: "preset-1",
      category: "review",
      importance_tier: "b",
      importance_value: 5,
      state: 2,
      due: STAMP,
      reps: 2,
      lapses: 0,
      stability: 1,
      difficulty: 5,
      content: { note_id: `note-${cardId}` },
    })),
  } as unknown as ReviewStreamOut;
}

function pendingSession(
  state: SessionStateOut,
  ended = false,
): PendingAdvance {
  return {
    sessionState: state,
    ended,
    rating: 3,
    entryId: "log-1",
  };
}

beforeEach(() => {
  resetReviewEditorReturns();
});

describe("review editor return store", () => {
  it("keeps the latest record per pane and isolates panes", () => {
    rememberReviewEditorReturn("pane-a", stored("card-a"));
    rememberReviewEditorReturn("pane-b", stored("card-b"));
    rememberReviewEditorReturn("pane-a", stored("card-c"));

    expect(peekReviewEditorReturn("pane-a")?.cardId).toBe("card-c");
    expect(peekReviewEditorReturn("pane-b")?.cardId).toBe("card-b");
    expect(peekReviewEditorReturn("missing")).toBeNull();
  });

  it("takes the record once and clears it", () => {
    rememberReviewEditorReturn("pane-a", stored("card-a"));
    expect(takeReviewEditorReturn("pane-a")?.cardId).toBe("card-a");
    expect(peekReviewEditorReturn("pane-a")).toBeNull();

    rememberReviewEditorReturn("pane-a", stored("card-a"));
    clearReviewEditorReturn("pane-a");
    expect(takeReviewEditorReturn("pane-a")).toBeNull();
  });

  it("freezes the stored arrays and records", () => {
    const source = stored("card-a");
    rememberReviewEditorReturn("pane-a", source);
    const remembered = peekReviewEditorReturn("pane-a");
    expect(Object.isFrozen(remembered)).toBe(true);
    expect(Object.isFrozen(remembered?.selectedOptionIds)).toBe(true);
    expect(Object.isFrozen(remembered?.typedInputs)).toBe(true);
  });

  it("carries a guest batch across the round trip", () => {
    const guestItem = stream(["card-g"]).items[0]!;
    rememberReviewEditorReturn("pane-a", {
      ...stored("card-g"),
      guest: {
        mode: "cram",
        items: [guestItem],
        index: 0,
        label: "Quick Find",
        surface: null,
        clock: { shownAt: 1, frozenMs: null, startedAt: 2, wasRunning: true },
        skipped: 1,
        gradedNoteIds: ["note-a"],
      },
    });
    const remembered = peekReviewEditorReturn("pane-a");
    expect(remembered?.guest?.mode).toBe("cram");
    expect(remembered?.guest?.items[0]?.card_id).toBe("card-g");
    expect(remembered?.guest?.gradedNoteIds).toEqual(["note-a"]);
    expect(Object.isFrozen(remembered?.guest)).toBe(true);
    expect(Object.isFrozen(remembered?.guest?.items)).toBe(true);
    expect(Object.isFrozen(remembered?.guest?.gradedNoteIds)).toBe(true);
  });

  it("carries an open past-card comparison and its held clock", () => {
    rememberReviewEditorReturn("pane-a", {
      ...stored("card-a"),
      peek: {
        entryId: "log-7",
        side: "front",
        clock: { shownAt: 1, frozenMs: null, startedAt: 2, wasRunning: true },
      },
    });
    const remembered = peekReviewEditorReturn("pane-a");
    expect(remembered?.peek?.entryId).toBe("log-7");
    expect(remembered?.peek?.side).toBe("front");
    expect(remembered?.peek?.clock?.startedAt).toBe(2);
    expect(Object.isFrozen(remembered?.peek)).toBe(true);
    expect(Object.isFrozen(remembered?.peek?.clock)).toBe(true);
  });
});

describe("planReviewEditorReturn", () => {
  it("pins the server's next card in an ungraded session", () => {
    const plan = planReviewEditorReturn(
      stored("card-a"),
      session("set-1", "active", [sessionItem("card-a")], "item-card-a"),
      null,
    );
    expect(plan?.item.cardId).toBe("card-a");
    expect(plan?.pending).toBeNull();
    expect(plan?.needsContent).toBe(false);
  });

  it("does not override a session that advanced past the stored card", () => {
    const plan = planReviewEditorReturn(
      stored("card-a"),
      session("set-1", "active", [sessionItem("card-b")], "item-card-b"),
      null,
    );
    expect(plan).toBeNull();
  });

  it("pins the stored card in the stream wherever the refetch orders it", () => {
    expect(
      planReviewEditorReturn(stored("card-a"), null, stream(["card-a"]))?.item
        .cardId,
    ).toBe("card-a");
    expect(
      planReviewEditorReturn(stored("card-a"), null, stream(["card-b", "card-a"]))
        ?.item.cardId,
    ).toBe("card-a");
    expect(
      planReviewEditorReturn(stored("card-a"), null, stream(["card-b"])),
    ).toBeNull();
  });

  it("restores an active session pause from the fresh session state", () => {
    const fresh = session(
      "set-1",
      "active",
      [sessionItem("card-a"), sessionItem("card-b")],
      "item-card-b",
    );
    const plan = planReviewEditorReturn(
      stored("card-a", pendingSession(session("set-1", "active", [], null))),
      fresh,
      null,
    );
    expect(plan?.item.cardId).toBe("card-a");
    expect(plan?.needsContent).toBe(false);
    // Next must apply the authoritative server state, not the stale snapshot.
    expect(plan?.pending?.sessionState).toBe(fresh);
  });

  it("drops a pause that belongs to a different active session", () => {
    const plan = planReviewEditorReturn(
      stored("card-a", pendingSession(session("set-1", "active", [], null))),
      session("set-2", "active", [sessionItem("card-b")], "item-card-b"),
      null,
    );
    expect(plan).toBeNull();
  });

  it("keeps the graded card from state when the pause's session ended", () => {
    const ended = session(
      "set-1",
      "ended",
      [sessionItem("card-a"), sessionItem("card-b")],
      null,
    );
    const plan = planReviewEditorReturn(
      stored("card-a", pendingSession(ended, true)),
      // getActiveSession returns null for ended sets.
      null,
      stream(["card-b"]),
    );
    expect(plan?.item.cardId).toBe("card-a");
    expect(plan?.needsContent).toBe(true);
    expect(plan?.pending?.ended).toBe(true);
  });

  it("uses the snapshot when the graded card left the session queue", () => {
    const fresh = session("set-1", "active", [sessionItem("card-b")], "item-card-b");
    const plan = planReviewEditorReturn(
      stored("card-a", pendingSession(session("set-1", "active", [], null))),
      fresh,
      null,
    );
    expect(plan?.item.cardId).toBe("card-a");
    expect(plan?.needsContent).toBe(true);
  });

  it("restores a sessionless pause only without an active session", () => {
    const pause: PendingAdvance = {
      sessionState: null,
      ended: false,
      rating: 3,
      entryId: "log-1",
    };
    const plan = planReviewEditorReturn(
      stored("card-a", pause),
      null,
      stream(["card-b"]),
    );
    expect(plan?.item.cardId).toBe("card-a");
    expect(plan?.needsContent).toBe(true);
    expect(plan?.pending).toBe(pause);

    expect(
      planReviewEditorReturn(
        stored("card-a", pause),
        session("set-1", "active", [sessionItem("card-b")], "item-card-b"),
        stream(["card-b"]),
      ),
    ).toBeNull();
  });
});
