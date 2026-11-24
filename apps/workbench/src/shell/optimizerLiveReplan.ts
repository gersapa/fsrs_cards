/**
 * Pure decisions for the live optimizer queue refresh (ADR 0195).
 */

/** A queue plan older than this is refreshed on the next review. */
export const OPTIMIZER_LIVE_REPLAN_MAX_AGE_MS = 20 * 60 * 1000;

export type LiveReplanTrigger = "attempts" | "age";

export interface LiveReplanDecisionInput {
  enabled: boolean;
  status: string | null | undefined;
  attemptsSinceReplan: number | null | undefined;
  remaining: number | null | undefined;
  queuePlanCreatedAt: string | null | undefined;
  interval: number;
  now?: number;
  inFlight?: boolean;
  maxAgeMs?: number;
}

/**
 * Why a fresh plan should be requested now, or ``null``.
 *
 * The attempt trigger is server-derived (``attempts_since_replan``), so it
 * survives reloads. The age trigger only applies after at least one attempt, so
 * a freshly started session never spends compute before the learner reviews.
 */
export function liveReplanDecision(
  input: LiveReplanDecisionInput,
): LiveReplanTrigger | null {
  if (!input.enabled || input.inFlight) {
    return null;
  }
  if (input.status !== "active") {
    return null;
  }
  if (input.remaining !== null && input.remaining !== undefined && input.remaining <= 0) {
    return null;
  }
  const used = input.attemptsSinceReplan ?? 0;
  if (used >= Math.max(1, input.interval)) {
    return "attempts";
  }
  if (used > 0 && input.queuePlanCreatedAt) {
    const created = Date.parse(input.queuePlanCreatedAt);
    if (Number.isFinite(created)) {
      const now = input.now ?? Date.now();
      const maxAge = input.maxAgeMs ?? OPTIMIZER_LIVE_REPLAN_MAX_AGE_MS;
      if (now - created >= maxAge) {
        return "age";
      }
    }
  }
  return null;
}

/** Apply a queue state only when its revision is newer than the current one. */
export function isNewerQueueState(
  currentRevision: number | null | undefined,
  incomingRevision: number | null | undefined,
): boolean {
  if (incomingRevision === null || incomingRevision === undefined) {
    return false;
  }
  if (currentRevision === null || currentRevision === undefined) {
    return true;
  }
  return incomingRevision > currentRevision;
}

const HINTS: Record<string, string> = {
  budget_exhausted: "Today's exam budget is used. Keeping the current queue.",
  day_changed: "The study day changed. Reopen Exam optimized to roll over.",
  plan_not_actionable: "The new exam plan had no usable cards. Keeping the current queue.",
  no_plan_today: "The new exam plan has no actions today. Keeping the current queue.",
  today_complete: "Today's exam plan is complete. Keeping the current queue.",
  plan_superseded: "The plan changed. The queue will refresh on a later attempt.",
  session_changed: "The queue changed elsewhere. The next refresh will use it.",
  compute_failed: "The exam plan could not refresh. Keeping the current queue.",
  plan_unavailable: "The exam plan is unavailable. Keeping the current queue.",
  not_active: "The exam session is not active.",
};

export function liveReplanHint(reason: unknown): string | null {
  if (typeof reason !== "string") {
    return null;
  }
  return HINTS[reason] ?? null;
}

/** Reasons that stay settled until the next review or session change. */
export function isTerminalLiveReplanReason(reason: unknown): boolean {
  return reason === "budget_exhausted" || reason === "day_changed";
}
