/**
 * In-memory app-session trail of graded cards, and its pure helpers.
 *
 * Ordinary review is often sessionless, and a graded card is removed from the
 * local queue immediately. The server keeps no content snapshot for a stream,
 * so the only faithful source for a past card is what the panel already
 * rendered. These entries are snapshots the comparison never rates: showing a
 * past card writes no review or log, though its card tools still edit the
 * stored card.
 *
 * The entry type and pure helpers live in the shell so Quick Find can append
 * the same entries without importing a panel module.
 */

import type { PresentationOut } from "@fsrs-cards/api-client";

import {
  correctAnswerLetters,
  formatCorrectAnswers,
  type ChoiceRow,
} from "../noteTypes/cardSegments";
import { fieldDisplayText } from "../noteTypes/fieldText";
import { typedAnswerMatches, typedSegmentMatches } from "./typedAnswer";
import type { ReviewCardView } from "./reviewCard";

/** Older entries are dropped once the trail exceeds this size. */
export const PEEK_HISTORY_LIMIT = 100;

export type PeekHistorySource = "session" | "stream" | "cram";

/**
 * How the card was served. A plain session grade has no register (`null`); an
 * ad-hoc stream and a guest batch carry the register the learner picked.
 */
export type ReviewRegisterMode = "standard" | "forced" | "cram" | null;

export const TRAIL_MODE_LABELS: Readonly<
  Record<Exclude<ReviewRegisterMode, null>, string>
> = {
  standard: "Standard",
  forced: "Forced",
  cram: "Cram",
};

export interface ReviewHistoryEntry {
  /** Review log id, or the client idempotency id for a cram practice card. */
  id: string;
  /** The card as it was rendered when it was graded. */
  card: ReviewCardView;
  rating: number;
  presentation: PresentationOut | null;
  selectedOptionIds: readonly string[];
  typedInput: string;
  typedInputs: Readonly<Record<string, string>>;
  sessionId: string | null;
  source: PeekHistorySource;
  mode: ReviewRegisterMode;
  /** True when the grade came from a guest batch. */
  guest?: boolean;
  gradedAt: number;
}

export interface BuildHistoryEntryInput {
  id: string;
  card: ReviewCardView;
  rating: number;
  presentation: PresentationOut | null;
  selectedOptionIds: readonly string[];
  typedInput: string;
  typedInputs: Readonly<Record<string, string>>;
  sessionId: string | null;
  source: PeekHistorySource;
  /** Defaults to `null`: a plain session grade has no register. */
  mode?: ReviewRegisterMode;
  guest?: boolean;
  now?: number;
}

/**
 * Copy the mutable pieces of the review surface so a later reset cannot change
 * what the trail shows.
 */
export function buildHistoryEntry(
  input: BuildHistoryEntryInput,
): ReviewHistoryEntry {
  return {
    id: input.id,
    card: input.card,
    rating: input.rating,
    presentation: input.presentation,
    selectedOptionIds: [...input.selectedOptionIds],
    typedInput: input.typedInput,
    typedInputs: { ...input.typedInputs },
    sessionId: input.sessionId,
    source: input.source,
    mode: input.mode ?? null,
    ...(input.guest === true ? { guest: true } : {}),
    gradedAt: input.now ?? Date.now(),
  };
}

/**
 * Append a graded card. A repeated callback with the same log id is ignored,
 * and the oldest entries are dropped at the cap. Oldest first, newest last.
 */
export function pushHistoryEntry(
  trail: readonly ReviewHistoryEntry[],
  entry: ReviewHistoryEntry,
  limit = PEEK_HISTORY_LIMIT,
): ReviewHistoryEntry[] {
  if (trail.some((existing) => existing.id === entry.id)) {
    return [...trail];
  }
  const next = [...trail, entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Undo removes only the newest entry for the restored card. */
export function removeHistoryCard(
  trail: readonly ReviewHistoryEntry[],
  cardId: string,
): ReviewHistoryEntry[] {
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    if (trail[index]?.card.cardId === cardId) {
      return [...trail.slice(0, index), ...trail.slice(index + 1)];
    }
  }
  return [...trail];
}

/**
 * Remove one exact entry. An undo prefers the log id so it cannot delete a
 * newer Quick Find grade for the same card.
 */
export function removeHistoryEntry(
  trail: readonly ReviewHistoryEntry[],
  entryId: string,
): ReviewHistoryEntry[] {
  return trail.filter((entry) => entry.id !== entryId);
}

/**
 * Swap a snapshot's rendered card content after its note was edited. Grading
 * history, inputs, and the entry id stay as they were.
 */
export function refreshHistoryEntryContent(
  entry: ReviewHistoryEntry,
  content: ReviewCardView["content"],
): ReviewHistoryEntry {
  return { ...entry, card: { ...entry.card, content } };
}

/** Longest question line the jump list shows before ellipsizing. */
const TRAIL_ROW_LABEL_LIMIT = 80;

export interface ReviewTrailMenuRow {
  /** Index in the oldest-first trail, ready for `onSelectEntry(index)`. */
  index: number;
  id: string;
  /** One-line question text, ellipsized for the list. */
  label: string;
  rating: number;
  ratingLabel: string;
  mode: ReviewRegisterMode;
  modeLabel: string | null;
  /** Short local time from `gradedAt`. */
  time: string;
}

function trailRowLabel(question: string): string {
  const text = fieldDisplayText(question);
  if (!text) {
    return "Untitled card";
  }
  return text.length > TRAIL_ROW_LABEL_LIMIT
    ? `${text.slice(0, TRAIL_ROW_LABEL_LIMIT - 1)}…`
    : text;
}

function trailRowTime(gradedAt: number): string {
  const date = new Date(gradedAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Rows for the footer jump list, newest first. The original trail index is
 * kept so a row can open the same peek position the arrows walk to.
 */
export function trailMenuRows(
  entries: readonly ReviewHistoryEntry[],
  ratingLabels: Readonly<Record<number, string>>,
): ReviewTrailMenuRow[] {
  const rows: ReviewTrailMenuRow[] = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry) {
      continue;
    }
    rows.push({
      index,
      id: entry.id,
      label: trailRowLabel(entry.card.content.question),
      rating: entry.rating,
      ratingLabel: ratingLabels[entry.rating] ?? String(entry.rating),
      mode: entry.mode,
      modeLabel: entry.mode === null ? null : TRAIL_MODE_LABELS[entry.mode],
      time: trailRowTime(entry.gradedAt),
    });
  }
  return rows;
}

export type HistoryDirection = "older" | "newer";

/**
 * `null` means the live current card. Older from live opens the newest graded
 * card; newer from the newest graded card returns to live. The oldest entry
 * clamps.
 */
export function stepHistoryIndex(
  index: number | null,
  length: number,
  direction: HistoryDirection,
): number | null {
  if (length <= 0) {
    return null;
  }
  if (direction === "older") {
    if (index === null) {
      return length - 1;
    }
    return Math.max(0, index - 1);
  }
  if (index === null || index >= length - 1) {
    return null;
  }
  return index + 1;
}

export function canStepHistory(
  index: number | null,
  length: number,
  direction: HistoryDirection,
): boolean {
  return (
    stepHistoryIndex(index, length, direction) !== index && length > 0
  );
}

export type PeekSide = "front" | "back";

export function togglePeekSide(side: PeekSide): PeekSide {
  return side === "front" ? "back" : "front";
}

/**
 * The same rows the live card builds, but from the snapshot. Correctness is
 * hidden on the front side so a past card still reads as a question.
 */
export function historyChoiceRows(
  entry: ReviewHistoryEntry,
  revealCorrectness: boolean,
): ChoiceRow[] {
  const presentation = entry.presentation;
  if (!presentation) {
    return [];
  }
  const answered =
    presentation.answered_at !== null && presentation.answered_at !== undefined;
  return [...presentation.options]
    .sort((left, right) => left.display_position - right.display_position)
    .map((option, index) => ({
      key: option.option_id,
      text: option.text,
      letter: `${String.fromCharCode(97 + index)})`,
      isCorrect:
        revealCorrectness && answered ? option.is_correct : null,
      selected:
        option.selected ||
        entry.selectedOptionIds.includes(option.option_id),
    }));
}

export function historyCorrectAnswers(entry: ReviewHistoryEntry): string {
  return formatCorrectAnswers(
    correctAnswerLetters(historyChoiceRows(entry, true)),
  );
}

export function historyTypedCorrect(
  entry: ReviewHistoryEntry,
): boolean | null {
  const content = entry.card.content;
  if (content.kind === "multiple_choice" || content.answer_mode !== "typed") {
    return null;
  }
  return typedAnswerMatches(
    entry.typedInput,
    content.typed_answer ?? content.answer ?? "",
  );
}

export function historyInlineTypedCorrect(
  entry: ReviewHistoryEntry,
  key: string,
  segment: { text: string; modifiers: readonly string[] },
): boolean | null {
  return typedSegmentMatches(
    entry.typedInputs[key] ?? "",
    segment.text,
    segment.modifiers,
  );
}

export interface PeekClockSnapshot {
  shownAt: number;
  frozenMs: number | null;
  startedAt: number;
  /** True when peek time must be excluded from the card's duration. */
  wasRunning: boolean;
}

/** Capture the live card's clock before it is frozen for the peek. */
export function freezePeekClock(input: {
  shownAt: number;
  frozenMs: number | null;
  now: number;
}): PeekClockSnapshot {
  return {
    shownAt: input.shownAt,
    frozenMs: input.frozenMs,
    startedAt: input.now,
    wasRunning: input.shownAt > 0 && input.frozenMs === null,
  };
}

/**
 * Return the clock with the peek interval removed. A clock that was already
 * stopped (stop-timer-on-answer, or the graded pause) is restored unchanged.
 */
export function restorePeekClock(
  snapshot: PeekClockSnapshot,
  options: {
    now: number;
    stopTimerOnAnswer: boolean;
    revealed: boolean;
  },
): { shownAt: number; frozenMs: number | null } {
  if (!snapshot.wasRunning) {
    return { shownAt: snapshot.shownAt, frozenMs: snapshot.frozenMs };
  }
  const shownAt =
    snapshot.shownAt + Math.max(0, options.now - snapshot.startedAt);
  return {
    shownAt,
    frozenMs:
      options.stopTimerOnAnswer && options.revealed
        ? Math.max(0, options.now - shownAt)
        : null,
  };
}
