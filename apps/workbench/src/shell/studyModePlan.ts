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
};

export function examModeReady(
  plan: ExamPlanOut | null,
  activeOptimizer = false,
): boolean {
  if (activeOptimizer) {
    return true;
  }
  if (!plan || plan.stale || !plan.next_action) {
    return false;
  }
  const remaining = plan.budget?.remaining;
  return remaining === null || remaining === undefined || remaining > 0;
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
  if (plan.stale) {
    return "Plan is stale. Replan in Exam planner.";
  }
  if (plan.next_action) {
    return "Today's plan order, with the optimizer attempt budget.";
  }
  return "The plan has no actions for today.";
}

export function fallbackText(reason: unknown): string {
  const key = typeof reason === "string" ? reason : "";
  return FALLBACK_TEXT[key] ?? "The normal queue started instead of the exam plan.";
}
