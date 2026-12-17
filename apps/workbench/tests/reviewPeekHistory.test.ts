import type { PresentationOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  PEEK_HISTORY_LIMIT,
  TRAIL_MODE_LABELS,
  buildHistoryEntry,
  canStepHistory,
  freezePeekClock,
  historyChoiceRows,
  historyCorrectAnswers,
  historyInlineTypedCorrect,
  historyTypedCorrect,
  pushHistoryEntry,
  removeHistoryCard,
  restorePeekClock,
  stepHistoryIndex,
  togglePeekSide,
  trailMenuRows,
  type BuildHistoryEntryInput,
  type ReviewHistoryEntry,
} from "../src/panels/review/reviewPeekHistory";
import type { ReviewCardView } from "../src/panels/review/reviewStream";

function card(overrides: Partial<ReviewCardView> = {}): ReviewCardView {
  return {
    cardId: "card-1",
    presetId: "preset-1",
    state: 2,
    due: "2026-12-02T00:00:00Z",
    reps: 3,
    lapses: 0,
    stability: 2,
    difficulty: 5,
    importanceTier: "b",
    importanceValue: 5,
    itemId: "item-1",
    originalDue: null,
    content: {
      kind: "basic",
      question: "Question",
      answer: "Answer",
      front_segments: [{ kind: "text", text: "Question", modifiers: [] }],
      answer_segments: [{ kind: "text", text: "Answer", modifiers: [] }],
      typed_answer: "Answer",
      answer_mode: "typed",
      options: [],
      note_id: "note-1",
      note_type: "basic",
      note_type_name: "Basic",
      template: "{{Front}}",
      template_name: "Card 1",
      css: "",
      allows_multiple_correct: false,
      multiple_correct_answers: false,
      card_definition_id: "definition-1",
      occlusion: null,
    },
    ...overrides,
  };
}

function cardWithQuestion(question: string): ReviewCardView {
  const base = card();
  return card({ content: { ...base.content, question } });
}

function presentation(): PresentationOut {
  return {
    presentation_id: "presentation-1",
    card_id: "card-1",
    note_id: "note-1",
    question: "Pick one",
    served_at: "2026-12-02T00:00:00Z",
    answered_at: "2026-12-02T00:01:00Z",
    is_correct: true,
    review_log_id: "log-1",
    selected_option_id: "option-b",
    selected_option_ids: ["option-b"],
    options: [
      {
        option_id: "option-b",
        display_position: 2,
        text: "Second",
        is_correct: false,
        selected: true,
      },
      {
        option_id: "option-a",
        display_position: 1,
        text: "First",
        is_correct: true,
        selected: false,
      },
    ],
  };
}

function entry(
  id = "log-1",
  overrides: Partial<BuildHistoryEntryInput> = {},
): ReviewHistoryEntry {
  return buildHistoryEntry({
    id,
    card: card(),
    rating: 3,
    presentation: null,
    selectedOptionIds: [],
    typedInput: "",
    typedInputs: {},
    sessionId: null,
    source: "stream",
    now: 1,
    ...overrides,
  });
}

describe("review history trail", () => {
  it("appends oldest-first, keeps the newest entries, and ignores repeats", () => {
    const first = entry("log-1");
    const second = entry("log-2");
    const trail = pushHistoryEntry(pushHistoryEntry([], first), second);
    expect(trail.map((item) => item.id)).toEqual(["log-1", "log-2"]);
    expect(pushHistoryEntry(trail, first).map((item) => item.id)).toEqual([
      "log-1",
      "log-2",
    ]);

    const many = Array.from({ length: PEEK_HISTORY_LIMIT + 2 }, (_, index) =>
      entry(`log-${index + 1}`),
    );
    const capped = many.reduce<ReviewHistoryEntry[]>(
      (current, item) => pushHistoryEntry(current, item),
      [],
    );
    expect(capped).toHaveLength(PEEK_HISTORY_LIMIT);
    expect(capped[0]?.id).toBe("log-3");
    expect(capped.at(-1)?.id).toBe(`log-${PEEK_HISTORY_LIMIT + 2}`);
  });

  it("does not mutate the input trail or a snapshot's collection fields", () => {
    const trail = [entry("log-1")];
    const next = pushHistoryEntry(trail, entry("log-2"));
    expect(trail).toHaveLength(1);
    expect(next).not.toBe(trail);

    const selected = ["option-a"];
    const typed = { "ci|Answer": "answer" };
    const snapshot = entry("log-3", {
      selectedOptionIds: selected,
      typedInputs: typed,
    });
    selected.push("option-b");
    typed["ci|Answer"] = "changed";
    expect(snapshot.selectedOptionIds).toEqual(["option-a"]);
    expect(snapshot.typedInputs["ci|Answer"]).toBe("answer");
  });

  it("records a guest batch entry distinctly from an ordinary stream grade", () => {
    expect(entry("log-1").guest).toBeUndefined();
    expect(entry("log-2", { guest: true }).guest).toBe(true);
  });

  it("removes only the newest entry for an undone card", () => {
    const first = entry("log-1");
    const second = entry("log-2");
    const third = entry("log-3", { card: card({ cardId: "card-2" }) });
    const trail = [first, second, third];
    expect(removeHistoryCard(trail, "card-1").map((item) => item.id)).toEqual([
      "log-1",
      "log-3",
    ]);
    expect(removeHistoryCard(trail, "card-2").map((item) => item.id)).toEqual([
      "log-1",
      "log-2",
    ]);
    expect(removeHistoryCard(trail, "missing")).toHaveLength(3);
  });

  it("walks older, clamps, and returns to live from the newest entry", () => {
    expect(stepHistoryIndex(null, 3, "older")).toBe(2);
    expect(stepHistoryIndex(2, 3, "older")).toBe(1);
    expect(stepHistoryIndex(0, 3, "older")).toBe(0);
    expect(stepHistoryIndex(1, 3, "newer")).toBe(2);
    expect(stepHistoryIndex(2, 3, "newer")).toBeNull();
    expect(stepHistoryIndex(null, 3, "newer")).toBeNull();
    expect(stepHistoryIndex(null, 0, "older")).toBeNull();

    expect(canStepHistory(null, 3, "older")).toBe(true);
    expect(canStepHistory(0, 3, "older")).toBe(false);
    expect(canStepHistory(2, 3, "newer")).toBe(true);
    expect(canStepHistory(null, 3, "newer")).toBe(false);
    expect(canStepHistory(null, 0, "older")).toBe(false);
  });

  it("flips the past card's side", () => {
    expect(togglePeekSide("back")).toBe("front");
    expect(togglePeekSide("front")).toBe("back");
  });
});

describe("review history rendering helpers", () => {
  it("sorts choices, letters them, hides or shows correctness, and marks selection", () => {
    const item = entry("log-1", { presentation: presentation() });
    const front = historyChoiceRows(item, false);
    expect(front.map((row) => [row.letter, row.text, row.isCorrect])).toEqual([
      ["a)", "First", null],
      ["b)", "Second", null],
    ]);
    expect(front.map((row) => row.selected)).toEqual([false, true]);
    expect(front[1]?.selected).toBe(true);

    const back = historyChoiceRows(item, true);
    expect(back.map((row) => [row.letter, row.isCorrect, row.selected])).toEqual([
      ["a)", true, false],
      ["b)", false, true],
    ]);
    expect(historyCorrectAnswers(item)).toBe("a)");
    expect(historyChoiceRows(entry("log-2"), true)).toEqual([]);
  });

  it("compares the whole typed answer and inline type segments", () => {
    const typed = entry("log-1", { typedInput: "answer" });
    expect(historyTypedCorrect(typed)).toBe(true);
    const wrong = entry("log-2", { typedInput: "different" });
    expect(historyTypedCorrect(wrong)).toBe(false);
    const recognition = entry("log-3", {
      card: card({
        content: {
          ...card().content,
          kind: "multiple_choice",
        },
      }),
    });
    expect(historyTypedCorrect(recognition)).toBeNull();

    const inline = entry("log-4", {
      typedInputs: { "ci|Answer": "answer" },
    });
    expect(
      historyInlineTypedCorrect(inline, "ci|Answer", {
        text: "Answer",
        modifiers: ["ci"],
      }),
    ).toBe(true);
    expect(
      historyInlineTypedCorrect(inline, "ci|Answer", {
        text: "Answer",
        modifiers: [],
      }),
    ).toBe(false);
  });
});

describe("review register and jump list", () => {
  it("defaults an entry to no register and keeps a supplied mode", () => {
    expect(entry("log-1").mode).toBeNull();
    expect(entry("log-2", { mode: "standard" }).mode).toBe("standard");
    expect(entry("log-3", { mode: "forced" }).mode).toBe("forced");
    expect(entry("log-4", { mode: "cram" }).mode).toBe("cram");
    expect(entry("log-5", { mode: null }).mode).toBeNull();
  });

  it("labels the registers", () => {
    expect(TRAIL_MODE_LABELS).toEqual({
      standard: "Standard",
      forced: "Forced",
      cram: "Cram",
    });
  });

  it("builds newest-first rows with the original trail index", () => {
    const rows = trailMenuRows(
      [
        entry("log-1", {
          card: cardWithQuestion("Older"),
          rating: 2,
          mode: "standard",
          now: Date.UTC(2026, 11, 10, 9, 5),
        }),
        entry("log-2", {
          card: cardWithQuestion("Newer"),
          rating: 4,
          mode: "cram",
          now: Date.UTC(2026, 11, 10, 10, 30),
        }),
      ],
      { 2: "Hard", 4: "Easy" },
    );

    expect(
      rows.map((row) => ({
        index: row.index,
        id: row.id,
        label: row.label,
        ratingLabel: row.ratingLabel,
        mode: row.mode,
        modeLabel: row.modeLabel,
      })),
    ).toEqual([
      {
        index: 1,
        id: "log-2",
        label: "Newer",
        ratingLabel: "Easy",
        mode: "cram",
        modeLabel: "Cram",
      },
      {
        index: 0,
        id: "log-1",
        label: "Older",
        ratingLabel: "Hard",
        mode: "standard",
        modeLabel: "Standard",
      },
    ]);
    expect(rows[0]?.time).toMatch(/\d{1,2}:\d{2}/);
    expect(rows[0]?.rating).toBe(4);
  });

  it("leaves the mode label blank for a plain session grade", () => {
    const rows = trailMenuRows([entry("log-1", { mode: null })], {
      3: "Good",
    });
    expect(rows[0]?.modeLabel).toBeNull();
  });

  it("ellipsizes a long question and falls back for an empty one", () => {
    const [long] = trailMenuRows(
      [entry("log-1", { card: cardWithQuestion("x".repeat(120)) })],
      {},
    );
    expect(long?.label).toHaveLength(80);
    expect(long?.label.endsWith("…")).toBe(true);

    const [linked] = trailMenuRows(
      [
        entry("log-2", {
          card: cardWithQuestion("[Read me](https://example.com)"),
        }),
      ],
      {},
    );
    expect(linked?.label).toBe("Read me");

    const [blank] = trailMenuRows(
      [entry("log-3", { card: cardWithQuestion("   ") })],
      {},
    );
    expect(blank?.label).toBe("Untitled card");
  });
});

describe("review peek clock", () => {
  it("excludes the peek interval from a running clock", () => {
    const snapshot = freezePeekClock({ shownAt: 1_000, frozenMs: null, now: 1_500 });
    expect(snapshot.wasRunning).toBe(true);
    expect(
      restorePeekClock(snapshot, {
        now: 2_500,
        stopTimerOnAnswer: false,
        revealed: false,
      }),
    ).toEqual({ shownAt: 2_000, frozenMs: null });
  });

  it("keeps an already frozen clock unchanged", () => {
    const snapshot = freezePeekClock({ shownAt: 1_000, frozenMs: 400, now: 1_500 });
    expect(snapshot.wasRunning).toBe(false);
    expect(
      restorePeekClock(snapshot, {
        now: 2_500,
        stopTimerOnAnswer: false,
        revealed: false,
      }),
    ).toEqual({ shownAt: 1_000, frozenMs: 400 });
  });

  it("freezes at the reveal point when stop-timer-on-answer is set", () => {
    const snapshot = freezePeekClock({ shownAt: 1_000, frozenMs: null, now: 1_500 });
    expect(
      restorePeekClock(snapshot, {
        now: 2_500,
        stopTimerOnAnswer: true,
        revealed: true,
      }),
    ).toEqual({ shownAt: 2_000, frozenMs: 500 });
  });

  it("treats a missing clock as not running", () => {
    const snapshot = freezePeekClock({ shownAt: 0, frozenMs: null, now: 1_500 });
    expect(snapshot.wasRunning).toBe(false);
    expect(
      restorePeekClock(snapshot, {
        now: 2_500,
        stopTimerOnAnswer: true,
        revealed: true,
      }),
    ).toEqual({ shownAt: 0, frozenMs: null });
  });
});
