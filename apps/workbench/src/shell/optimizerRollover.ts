/**
 * Shared optimizer-session rollover used by the Study Mode header and the
 * opt-in mid-review controller. The pure helpers keep the behavior testable.
 */

import type {
  ExamPlanOut,
  FsrsCardsClient,
  SessionStateOut,
} from "@fsrs-cards/api-client";

import type { WorkbenchEventBus } from "./events";
import {
  OPTIMIZER_ROLLOVER_REASON,
  planRefreshReason,
  refreshHint,
  rolloverHint,
  type ExamPlanRefreshReason,
} from "./studyModePlan";

const START_OPTIMIZER = {
  filtered: false,
  optimizer: true,
  allow_ahead: false,
  start_ahead: false,
  ahead_horizon_days: 1,
} as const;

const START_NORMAL = { ...START_OPTIMIZER, optimizer: false } as const;

/** Refresh stale or empty plans, but never reset an exhausted budget window. */
export function autoRolloverRefreshReason(
  plan: ExamPlanOut | null,
): ExamPlanRefreshReason | null {
  const reason = planRefreshReason(plan);
  return reason === "budget_exhausted" ? null : reason;
}

export function shouldRequestRollover(input: {
  code: string | null | undefined;
  enabled: boolean;
  sessionMode: string | null | undefined;
  sessionId: string | null | undefined;
}): boolean {
  return (
    input.code === "optimizer_session_expired" &&
    input.enabled &&
    input.sessionMode === "optimizer" &&
    typeof input.sessionId === "string" &&
    input.sessionId.length > 0
  );
}

export async function refreshPlanOnce(
  client: FsrsCardsClient,
  events: WorkbenchEventBus,
  latest: ExamPlanOut | null,
  { allowBudgetExhausted = false }: { allowBudgetExhausted?: boolean } = {},
): Promise<ExamPlanOut | null> {
  const reason = planRefreshReason(latest);
  if (latest === null || reason === null) {
    return latest;
  }
  if (reason === "budget_exhausted" && !allowBudgetExhausted) {
    return latest;
  }
  events.emit("status.hint", { text: refreshHint(reason) });
  await client.rollingReplanExamPlan(latest.plan_id);
  return (await client.getLatestExamPlan().catch(() => null)) ?? latest;
}

export interface OptimizerRolloverOutcome {
  kind: "started" | "fallback";
  state: SessionStateOut;
  reason: string | null;
}

export async function rolloverOptimizerSession(
  client: FsrsCardsClient,
  events: WorkbenchEventBus,
  { allowBudgetExhausted = false }: { allowBudgetExhausted?: boolean } = {},
): Promise<OptimizerRolloverOutcome> {
  events.emit("status.hint", { text: rolloverHint() });
  const active = await client.getActiveSession().catch(() => null);
  if (active?.session.mode === "optimizer") {
    await client.endSession(active.session.session_id, {
      reason: OPTIMIZER_ROLLOVER_REASON,
    });
    events.emit("session.ended", {
      sessionId: active.session.session_id,
      status: "ended",
    });
  }
  const latest = await client.getLatestExamPlan().catch(() => null);
  try {
    await refreshPlanOnce(client, events, latest, { allowBudgetExhausted });
  } catch {
    const state = await client.startSession(START_NORMAL);
    events.emit("session.started", { sessionId: state.session.session_id });
    return { kind: "fallback", state, reason: "optimizer_refresh_failed" };
  }
  const state = await client.startSession(START_OPTIMIZER);
  events.emit("session.started", { sessionId: state.session.session_id });
  if (state.session.mode !== "optimizer") {
    const fallback = state.session.coverage.optimizer_fallback;
    return {
      kind: "fallback",
      state,
      reason:
        typeof fallback === "string" ? fallback : "optimizer_rollover_failed",
    };
  }
  return { kind: "started", state, reason: null };
}
