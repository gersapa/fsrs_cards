/**
 * Which kind of grade Quick Find may submit.
 *
 * A sessionless real review is preferred when the backend would serve the card
 * normally. Cram is the safe fallback: it never replaces the Review queue or
 * the reviewer's exact place. Blocked means there is no safe grade at all.
 *
 * Pure helpers so the decision matrix and the daily-limit fallback are testable
 * without a browser.
 */

import {
  FsrsCardsApiError,
  type PresentationOut,
  type SessionCardContentOut,
} from "@fsrs-cards/api-client";

import { buildHistoryEntry, type ReviewHistoryEntry } from "../reviewPeek";
import type { ReviewCardView } from "../reviewCard";

export type QuickFindGradeMode = "real" | "cram" | "blocked";

export type QuickFindBlockedReason =
  | "unavailable"
  | "live-card"
  | "no-target";

export interface QuickFindGradeDecision {
  mode: QuickFindGradeMode;
  reason?: QuickFindBlockedReason;
}

export interface QuickFindGradeInput {
  /** The card appears in the Cram queue, so it is reviewable right now. */
  cramAvailable: boolean;
  /** The card appears in a Standard queue and no session is active. */
  standardAvailable: boolean;
  hasActiveSession: boolean;
  cardId: string;
  /** The card currently on screen in the target Review pane. */
  liveCardId: string | null;
  targetReviewPanelId: string | null;
}

export function decideQuickFindGrade(
  input: QuickFindGradeInput,
): QuickFindGradeDecision {
  if (!input.cramAvailable) {
    return { mode: "blocked", reason: "unavailable" };
  }
  if (input.liveCardId === input.cardId) {
    return { mode: "blocked", reason: "live-card" };
  }
  if (input.targetReviewPanelId === null) {
    return { mode: "blocked", reason: "no-target" };
  }
  if (!input.hasActiveSession && input.standardAvailable) {
    return { mode: "real" };
  }
  return { mode: "cram" };
}

/**
 * The real submission was refused by the daily allowance. Only this exact
 * refusal falls back to Cram; other errors are real errors.
 */
export function isDailyLimitError(error: unknown): boolean {
  if (error instanceof FsrsCardsApiError) {
    return error.code === "daily_limit_exceeded";
  }
  const record =
    typeof error === "object" && error !== null
      ? (error as Record<string, unknown>)
      : null;
  return (
    record?.code === "daily_limit_exceeded" &&
    (record.status === undefined || record.status === 409)
  );
}

/**
 * A recognition multiple-choice card asks the learner to pick options; a
 * free-recall MC card asks them to recall, so it has no `choices` segment.
 */
export function isRecognitionMultipleChoice(
  content: Pick<SessionCardContentOut, "kind" | "front_segments">,
): boolean {
  return (
    content.kind === "multiple_choice" &&
    content.front_segments.some((segment) => segment.kind === "choices")
  );
}

export interface QuickFindTrailEntryInput {
  id: string;
  card: ReviewCardView;
  rating: number;
  presentation: PresentationOut | null;
  selectedOptionIds: readonly string[];
  mode: Exclude<QuickFindGradeMode, "blocked">;
  now?: number;
}

/**
 * The trail entry uses the pre-grade snapshot the reviewer saw. Typed input is
 * not part of Quick Find grading yet, so both typed fields are empty.
 */
export function buildQuickFindTrailEntry(
  input: QuickFindTrailEntryInput,
): ReviewHistoryEntry {
  return buildHistoryEntry({
    id: input.id,
    card: input.card,
    rating: input.rating,
    presentation: input.presentation,
    selectedOptionIds: input.selectedOptionIds,
    typedInput: "",
    typedInputs: {},
    sessionId: null,
    source: input.mode === "real" ? "stream" : "cram",
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
}
