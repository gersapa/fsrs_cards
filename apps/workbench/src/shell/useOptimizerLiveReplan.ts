/**
 * Always-mounted controller for the live optimizer queue refresh (ADR 0195).
 *
 * It trusts the server's cumulative budget and revision rather than counting
 * locally, so reloads and multiple tabs stay consistent. One request per
 * session at a time; the running queue keeps serving while it is in flight.
 */

import { useEffect, useRef } from "react";

import type { SessionStateOut } from "@fsrs-cards/api-client";

import { liveReplanDecision, liveReplanHint } from "./optimizerLiveReplan";
import {
  getOptimizerLiveReplan,
} from "./optimizerLiveReplanPreference";
import type { PanelServices } from "./types";

interface LiveState {
  sessionId: string;
  status: string;
  attemptCap: number;
  attemptsUsed: number;
  attemptsSinceReplan: number;
  remaining: number;
  queuePlanCreatedAt: string | null;
  queueRevision: number;
}

function liveStateOf(state: SessionStateOut | null): LiveState | null {
  if (state?.session.mode !== "optimizer") {
    return null;
  }
  const budget = state.session.optimizer_budget;
  if (!budget) {
    return null;
  }
  return {
    sessionId: state.session.session_id,
    status: state.session.status,
    attemptCap: budget.attempt_cap,
    attemptsUsed: budget.attempts_used,
    attemptsSinceReplan: budget.attempts_since_replan,
    remaining: budget.remaining,
    queuePlanCreatedAt: budget.queue_plan_created_at ?? null,
    queueRevision: budget.queue_revision,
  };
}

export function useOptimizerLiveReplan(services: PanelServices): void {
  const { client, events } = services;
  const live = useRef<LiveState | null>(null);
  const inFlight = useRef(new Set<string>());
  const lastHintAt = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const setState = (state: SessionStateOut | null) => {
      live.current = liveStateOf(state);
    };

    const seed = async () => {
      const state = await client.getActiveSession().catch(() => null);
      if (!cancelled) {
        setState(state);
      }
    };

    const hint = (reason: unknown) => {
      const text = liveReplanHint(reason);
      if (text === null) {
        return;
      }
      const now = Date.now();
      if (now - lastHintAt.current < 60_000) {
        return;
      }
      lastHintAt.current = now;
      events.emit("status.hint", { text });
    };

    const maybeReplan = async () => {
      const state = live.current;
      if (state === null) {
        return;
      }
      const preference = getOptimizerLiveReplan();
      const trigger = liveReplanDecision({
        enabled: preference.enabled,
        status: state.status,
        attemptsSinceReplan: state.attemptsSinceReplan,
        remaining: state.remaining,
        queuePlanCreatedAt: state.queuePlanCreatedAt,
        interval: preference.attemptInterval,
        inFlight: inFlight.current.has(state.sessionId),
      });
      if (trigger === null) {
        return;
      }
      inFlight.current.add(state.sessionId);
      try {
        const result = await client.replanOptimizerSession(state.sessionId, {
          expected_queue_revision: state.queueRevision,
          evaluation_rollouts: 10,
          search_rollouts: 1,
        });
        if (cancelled) {
          return;
        }
        setState(result.session);
        if (result.outcome === "replanned") {
          const budget = result.session.session.optimizer_budget;
          if (budget) {
            events.emit("session.queueReplanned", {
              sessionId: result.session.session.session_id,
              queueRevision: budget.queue_revision,
              queuePlanId: budget.queue_plan_id ?? "",
            });
            events.emit("status.hint", {
              text: "Exam queue refreshed from a new plan.",
            });
          }
        } else {
          hint(result.reason);
        }
      } catch {
        hint("compute_failed");
      } finally {
        inFlight.current.delete(state.sessionId);
      }
    };

    const offs = [
      events.on("session.started", () => {
        void seed();
      }),
      events.on("session.ended", ({ sessionId }) => {
        if (live.current?.sessionId === sessionId) {
          live.current = null;
        }
      }),
      events.on("review.submitted", (payload) => {
        const state = live.current;
        if (
          state === null ||
          (payload.sessionId && payload.sessionId !== state.sessionId)
        ) {
          void seed().then(() => maybeReplan());
          return;
        }
        const attemptsUsed = payload.attemptsUsed ?? state.attemptsUsed;
        live.current = {
          ...state,
          attemptsUsed,
          remaining: Math.max(0, state.attemptCap - attemptsUsed),
          attemptsSinceReplan:
            payload.attemptsSinceReplan ?? state.attemptsSinceReplan,
          queueRevision: payload.queueRevision ?? state.queueRevision,
        };
        void maybeReplan();
      }),
      events.on("review.undone", () => {
        void seed();
      }),
    ];

    void seed();
    return () => {
      cancelled = true;
      for (const off of offs) {
        off();
      }
    };
  }, [client, events]);
}
