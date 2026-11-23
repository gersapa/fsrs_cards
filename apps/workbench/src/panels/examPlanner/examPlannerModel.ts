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

export function buildCreateExamPlan(input: {
  examAt: string;
  dailyAttemptCap: string;
  optimizer: "greedy" | "monte_carlo";
  deckIds: string[];
}): CreateExamPlan | null {
  const examAt = toIsoInstant(input.examAt);
  if (examAt === null) {
    return null;
  }
  const cap = input.dailyAttemptCap.trim();
  const dailyAttemptCap =
    cap === "" ? null : Number.isFinite(Number(cap)) ? Number(cap) : null;
  return {
    exam_at: examAt,
    plan_start_at: null,
    daily_attempt_cap: dailyAttemptCap,
    total_attempt_cap: null,
    allowed_study_dates: null,
    blackout_dates: [],
    optimizer: input.optimizer,
    scope: {
      preset_ids: [],
      deck_ids: input.deckIds,
      card_ids: [],
      tags: [],
      include_new_cards: true,
      exclude_card_ids: [],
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
