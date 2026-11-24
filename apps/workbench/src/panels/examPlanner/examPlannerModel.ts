import type { CreateExamPlan, ExamPlanOut } from "@fsrs-cards/api-client";

export const DEFAULT_DAILY_ATTEMPTS = 500;

export function defaultExamAt(now: Date = new Date()): string {
  const value = new Date(now.getTime());
  value.setDate(value.getDate() + 14);
  value.setHours(9, 0, 0, 0);
  return localInputValue(value);
}

export function localInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

export function toIsoInstant(value: string): string | null {
  if (!value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** Split a comma-separated input into trimmed, non-empty values. */
export function splitCommaList(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Parse a blank-or-non-negative-integer input; blank returns null. */
export function parseOptionalInt(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.trunc(parsed);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse a comma-separated date list; invalid entries are dropped. */
export function parseDateList(value: string): string[] | null {
  const dates = splitCommaList(value).filter((part) => ISO_DATE.test(part));
  return dates.length === 0 ? null : dates;
}

export interface CreateExamPlanInput {
  examAt: string;
  dailyAttemptCap: string;
  totalAttemptCap?: string;
  allowedStudyDates?: string;
  blackoutDates?: string;
  presetIds?: string;
  cardIds?: string;
  tags?: string;
  excludeCardIds?: string;
  optimizer: "greedy" | "monte_carlo";
  deckIds: string[];
}

export function buildCreateExamPlan(
  input: CreateExamPlanInput,
): CreateExamPlan | null {
  const examAt = toIsoInstant(input.examAt);
  if (examAt === null) {
    return null;
  }
  return {
    exam_at: examAt,
    plan_start_at: null,
    daily_attempt_cap: parseOptionalInt(input.dailyAttemptCap),
    daily_attempt_caps: null,
    total_attempt_cap: parseOptionalInt(input.totalAttemptCap ?? ""),
    allowed_study_dates: parseDateList(input.allowedStudyDates ?? ""),
    blackout_dates: parseDateList(input.blackoutDates ?? "") ?? [],
    optimizer: input.optimizer,
    scope: {
      preset_ids: splitCommaList(input.presetIds ?? ""),
      deck_ids: input.deckIds,
      card_ids: splitCommaList(input.cardIds ?? ""),
      tags: splitCommaList(input.tags ?? ""),
      include_new_cards: false,
      exclude_card_ids: splitCommaList(input.excludeCardIds ?? ""),
    },
  };
}

export interface PlanSummary {
  dayCount: number;
  actionCount: number;
  expectedAttempts: number;
  weightedRecall: number | null;
  deltaRecall: number | null;
  eligibleCards: number | null;
}

export function summarizePlan(plan: ExamPlanOut): PlanSummary {
  const days = plan.days ?? [];
  const prediction = plan.predictions ?? {};
  return {
    dayCount: days.length,
    actionCount: days.reduce((total, day) => total + day.actions.length, 0),
    expectedAttempts: days.reduce(
      (total, day) => total + day.expected_attempts,
      0,
    ),
    weightedRecall: numberOrNull(prediction.optimized_weighted_recall),
    deltaRecall: numberOrNull(prediction.delta_weighted_recall),
    eligibleCards: numberOrNull(prediction.eligible_cards),
  };
}

export function advisoryText(
  reason: string | null | undefined,
): string | null {
  switch (reason) {
    case null:
    case undefined:
      return null;
    case "stale":
      return "The plan is stale. Replan or use rolling replan for a fresh recommendation.";
    case "budget_exhausted":
      return "Today's optimizer attempt budget is used. Normal review still works.";
    case "no_plan_today":
      return "This plan has no study day for today.";
    case "today_complete":
      return "Today's planned cards are complete.";
    case "snapshot_unavailable":
      return "The current card state could not be read for a recommendation.";
    default:
      return null;
  }
}

export function shortCardId(cardId: string): string {
  return cardId.length > 8 ? cardId.slice(0, 8) : cardId;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
