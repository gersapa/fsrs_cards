import type { PresentationOut } from "@fsrs-cards/api-client";
import { FsrsCardsApiError } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildQuickFindTrailEntry,
  decideQuickFindGrade,
  isDailyLimitError,
  isRecognitionMultipleChoice,
} from "../src/shell/quickFind/quickFindGrade";
import { resolveQuickFindShortcut } from "../src/shell/quickFind/installQuickFindShortcut";
import { removeHistoryEntry } from "../src/shell/reviewPeek";
import type { ReviewCardView } from "../src/shell/reviewCard";

function shortcut(
  overrides: Partial<Parameters<typeof resolveQuickFindShortcut>[0]> = {},
) {
  return resolveQuickFindShortcut({
    key: "f",
    code: "KeyF",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    quickFindOpen: false,
    browseActive: false,
    modalOpen: false,
    ...overrides,
  });
}

describe("Quick Find shortcut", () => {
  it("opens on Ctrl+F and Cmd+F", () => {
    expect(shortcut()).toBe("open");
    expect(shortcut({ ctrlKey: false, metaKey: true })).toBe("open");
    expect(shortcut({ key: "F" })).toBe("open");
    // A layout-specific character still matches the physical key.
    expect(shortcut({ key: "ƒ", code: "KeyF" })).toBe("open");
  });

  it("keeps other chords and modified presses", () => {
    expect(shortcut({ ctrlKey: false })).toBeNull();
    expect(shortcut({ altKey: true })).toBeNull();
    expect(shortcut({ shiftKey: true })).toBeNull();
    expect(shortcut({ key: "g", code: "KeyG" })).toBeNull();
  });

  it("ignores repeated, composing, AltGr, and handled presses", () => {
    expect(shortcut({ repeat: true })).toBeNull();
    expect(shortcut({ isComposing: true })).toBeNull();
    expect(shortcut({ altGraph: true })).toBeNull();
    expect(shortcut({ defaultPrevented: true })).toBeNull();
  });

  it("defers to Browse and modal dialogs", () => {
    expect(shortcut({ browseActive: true })).toBeNull();
    expect(shortcut({ modalOpen: true })).toBeNull();
  });

  it("focuses the open window instead of opening another", () => {
    expect(shortcut({ quickFindOpen: true })).toBe("focus");
    expect(
      shortcut({ quickFindOpen: true, browseActive: true, modalOpen: true }),
    ).toBe("focus");
  });
});

describe("Quick Find grade decision", () => {
  const base = {
    cramAvailable: true,
    standardAvailable: false,
    hasActiveSession: false,
    cardId: "card-1",
    liveCardId: "other",
    targetReviewPanelId: "review-1",
  };

  it("uses a real sessionless review when Standard serves the card", () => {
    expect(
      decideQuickFindGrade({ ...base, standardAvailable: true }),
    ).toEqual({ mode: "real" });
  });

  it("uses Cram when a session is active or Standard does not serve it", () => {
    expect(
      decideQuickFindGrade({
        ...base,
        standardAvailable: true,
        hasActiveSession: true,
      }),
    ).toEqual({ mode: "cram" });
    expect(decideQuickFindGrade(base)).toEqual({ mode: "cram" });
  });

  it("blocks an unavailable card, the live card, and a missing target", () => {
    expect(
      decideQuickFindGrade({ ...base, cramAvailable: false }),
    ).toEqual({ mode: "blocked", reason: "unavailable" });
    expect(
      decideQuickFindGrade({ ...base, liveCardId: "card-1" }),
    ).toEqual({ mode: "blocked", reason: "live-card" });
    expect(
      decideQuickFindGrade({ ...base, targetReviewPanelId: null }),
    ).toEqual({ mode: "blocked", reason: "no-target" });
  });

  it("reports unavailability before the live-card and target checks", () => {
    expect(
      decideQuickFindGrade({
        ...base,
        cramAvailable: false,
        liveCardId: "card-1",
        targetReviewPanelId: null,
      }),
    ).toEqual({ mode: "blocked", reason: "unavailable" });
  });
});

describe("Quick Find daily-limit fallback", () => {
  it("recognizes the one refusal that falls back to Cram", () => {
    expect(
      isDailyLimitError(
        new FsrsCardsApiError(409, "daily_limit_exceeded", "Limit reached."),
      ),
    ).toBe(true);
    expect(
      isDailyLimitError({ status: 409, code: "daily_limit_exceeded" }),
    ).toBe(true);
    expect(isDailyLimitError({ code: "daily_limit_exceeded" })).toBe(true);
    // A 409 alone is not the daily-limit refusal; the code must match.
    expect(isDailyLimitError({ status: 409 })).toBe(false);
  });

  it("does not fall back on other errors", () => {
    expect(
      isDailyLimitError(new FsrsCardsApiError(500, "internal_error", "Boom")),
    ).toBe(false);
    expect(
      isDailyLimitError(new FsrsCardsApiError(409, "duplicate_review", "Dup")),
    ).toBe(false);
    expect(isDailyLimitError(new Error("offline"))).toBe(false);
    expect(isDailyLimitError(null)).toBe(false);
  });
});

describe("Quick Find recognition detection", () => {
  const content = (kind: string, kinds: string[]) =>
    ({
      kind,
      front_segments: kinds.map((segmentKind) => ({
        kind: segmentKind,
        text: "",
        modifiers: [],
      })),
    }) as never;

  it("treats multiple choice with a choices segment as recognition", () => {
    expect(
      isRecognitionMultipleChoice(content("multiple_choice", ["text", "choices"])),
    ).toBe(true);
  });

  it("treats free-recall multiple choice as not recognition", () => {
    expect(
      isRecognitionMultipleChoice(content("multiple_choice", ["text"])),
    ).toBe(false);
    expect(isRecognitionMultipleChoice(content("basic", ["choices"]))).toBe(
      false,
    );
  });
});

function card(): ReviewCardView {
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
    itemId: null,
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
  };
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
    options: [],
  };
}

describe("Quick Find trail entry", () => {
  it("copies the pre-grade snapshot into a sessionless entry", () => {
    const entry = buildQuickFindTrailEntry({
      id: "log-1",
      card: card(),
      rating: 4,
      presentation: presentation(),
      selectedOptionIds: ["option-b"],
      mode: "real",
      now: 42,
    });
    expect(entry).toMatchObject({
      id: "log-1",
      rating: 4,
      sessionId: null,
      source: "stream",
      typedInput: "",
      typedInputs: {},
      gradedAt: 42,
    });
    expect(entry.selectedOptionIds).toEqual(["option-b"]);
    expect(entry.card.cardId).toBe("card-1");
  });

  it("marks a Cram entry as cram", () => {
    const entry = buildQuickFindTrailEntry({
      id: "log-2",
      card: card(),
      rating: 2,
      presentation: null,
      selectedOptionIds: [],
      mode: "cram",
      now: 1,
    });
    expect(entry.source).toBe("cram");
    expect(entry.presentation).toBeNull();
  });
});

describe("Quick Find undo removal", () => {
  it("removes only the entry with the undone log id", () => {
    const now = Date.now();
    const older = buildQuickFindTrailEntry({
      id: "log-1",
      card: card(),
      rating: 3,
      presentation: null,
      selectedOptionIds: [],
      mode: "real",
      now,
    });
    const newer = buildQuickFindTrailEntry({
      id: "log-2",
      card: card(),
      rating: 3,
      presentation: null,
      selectedOptionIds: [],
      mode: "cram",
      now,
    });
    expect(
      removeHistoryEntry([older, newer], "log-1").map((entry) => entry.id),
    ).toEqual(["log-2"]);
    expect(removeHistoryEntry([older, newer], "missing")).toHaveLength(2);
  });
});
