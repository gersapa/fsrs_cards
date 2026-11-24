import { type ExamPlanOut } from "@fsrs-cards/api-client";

const FALLBACK_TEXT: Record<string, string> = {
  no_plan: "Create an exam plan first. The normal queue started instead.",
  stale:
    "The plan became stale after a review. Replan in Exam planner or resume the session.",
  budget_exhausted:
    "Today's optimizer budget is used. The normal queue started instead.",
  no_plan_today: "The plan has no actions today. The normal queue started instead.",
  today_complete: "Today's plan is complete. The normal queue started instead.",
  snapshot_unavailable:
    "The library could not be read for the plan. The normal queue started instead.",
  plan_not_actionable:
    "The plan is not actionable. Replan in Exam planner.",
  plan_cards_unavailable:
    "The planned cards are no longer available. The normal queue started instead.",
  optimizer_refresh_failed:
    "The exam plan could not refresh. The normal queue started instead.",
  optimizer_rollover_failed:
    "The exam plan could not refresh after the study day changed. The normal queue started instead.",
};

/** The free-text session end reason for a day-boundary rollover (ADR 0181). */
export const OPTIMIZER_ROLLOVER_REASON = "optimizer_rollover";

export type ExamPlanRefreshReason = "stale" | "no_action" | "budget_exhausted";

/**
 * Why starting Exam optimized should refresh the plan once, or ``null`` when
 * the latest plan is fresh, actionable, and still has attempts left.
 */
export function planRefreshReason(
  plan: ExamPlanOut | null,
): ExamPlanRefreshReason | null {
  if (!plan) {
    return null;
  }
  if (plan.stale) {
    return "stale";
  }
  if (plan.budget?.remaining === 0) {
    return "budget_exhausted";
  }
  if (!plan.next_action) {
    return "no_action";
  }
  return null;
}

export function needsPlanRefresh(plan: ExamPlanOut | null): boolean {
  return planRefreshReason(plan) !== null;
}

/**
 * A plan must exist to start (a refresh needs an id). An existing plan that is
 * stale, empty for today, or out of attempts is still startable: the header
 * performs exactly one rolling replan before the session starts.
 */
export function examModeReady(
  plan: ExamPlanOut | null,
  activeOptimizer = false,
): boolean {
  return activeOptimizer || plan !== null;
}

export function refreshHint(reason: ExamPlanRefreshReason): string {
  switch (reason) {
    case "stale":
      return "Plan is stale. Starting refreshes it once.";
    case "budget_exhausted":
      return "Today's attempt budget is used. Starting refreshes it once.";
    case "no_action":
      return "The plan has no actions for today. Starting refreshes it once.";
  }
}

export function rolloverHint(): string {
  return "The study day changed. Refreshing today's exam plan once…";
}

export function examModeDescription(
  plan: ExamPlanOut | null,
  loaded: boolean,
  activeOptimizer = false,
): string {
  if (activeOptimizer) {
    return "Resume the active exam session.";
  }
  if (!plan) {
    return loaded ? "Create an exam plan first." : "Checking the latest exam plan…";
  }
  const reason = planRefreshReason(plan);
  if (reason) {
    return refreshHint(reason);
  }
  return "Today's plan order, with the optimizer attempt budget.";
}

export function fallbackText(reason: unknown): string {
  const key = typeof reason === "string" ? reason : "";
  return FALLBACK_TEXT[key] ?? "The normal queue started instead of the exam plan.";
}
