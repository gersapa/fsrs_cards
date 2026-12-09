/**
 * Shared session metrics.
 *
 * The Overview's current-session block and the Review end screen both read the
 * same `SessionStateOut` payload. These helpers live in the shell so one panel
 * never imports another panel.
 */

import type { SessionStateOut, SessionSummaryOut } from "@fsrs-cards/api-client";

export interface SummaryMetric {
  key: string;
  label: string;
  value: string;
}

export type SessionMetricTone = "new" | "learning" | "review";

export interface SessionCount {
  key: string;
  label: string;
  value: number;
  tone?: SessionMetricTone;
}

export interface WeightedCoverageDeck {
  deck_id: string;
  weight_tenths: number;
  eligible: number;
  allocated: number;
  shortfall: number;
}

export interface WeightedCoverage {
  requested_target: number;
  effective_target: number;
  allocated: number;
  unallocated: number;
  learning: number;
  decks: WeightedCoverageDeck[];
}

const SESSION_ORIGINS: Record<string, string> = {
  normal: "Session",
  filtered: "Filtered set",
  weighted: "Weighted set",
};

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The mode label shown beside a session, for example "Filtered set". */
export function sessionModeLabel(mode: string): string {
  return SESSION_ORIGINS[mode] ?? "Session";
}

/** Pending session items by card state: New, Learning (incl. relearning), Review. */
export function pendingStateCounts(state: SessionStateOut): SessionCount[] {
  const pending = state.items.filter((item) => item.status === "planned");
  const newCount = pending.filter((item) => item.state === 0).length;
  const learningCount = pending.filter(
    (item) => item.state === 1 || item.state === 3,
  ).length;
  const reviewCount = pending.filter((item) => item.state === 2).length;
  return [
    { key: "pending-new", label: "New", value: newCount, tone: "new" },
    {
      key: "pending-learning",
      label: "Learning",
      value: learningCount,
      tone: "learning",
    },
    {
      key: "pending-review",
      label: "Review",
      value: reviewCount,
      tone: "review",
    },
  ];
}

/** The weighted allocation report, when the session carries one. */
export function sessionCoverage(
  session: SessionSummaryOut,
): WeightedCoverage | null {
  const coverage = session.coverage;
  if (
    typeof coverage !== "object" ||
    coverage === null ||
    typeof coverage.requested_target !== "number" ||
    typeof coverage.effective_target !== "number" ||
    typeof coverage.allocated !== "number" ||
    typeof coverage.unallocated !== "number" ||
    !Array.isArray(coverage.decks)
  ) {
    return null;
  }
  return coverage as unknown as WeightedCoverage;
}

/** The session's new/review allowances, when it recorded them. */
export function sessionLimitRows(session: SessionSummaryOut): SummaryMetric[] {
  const settings = session.settings as {
    new_limit?: unknown;
    review_limit?: unknown;
  };
  const newLimit = numberOrNull(settings.new_limit);
  const reviewLimit = numberOrNull(settings.review_limit);
  const limits: SummaryMetric[] = [];
  if (newLimit !== null) {
    limits.push({ key: "new-limit", label: "New limit", value: `${newLimit}` });
  }
  if (reviewLimit !== null) {
    limits.push({
      key: "review-limit",
      label: "Review limit",
      value: `${reviewLimit}`,
    });
  }
  return limits;
}

/** The session's target and weighted coverage rows. */
export function sessionTargetRows(session: SessionSummaryOut): SummaryMetric[] {
  const targets: SummaryMetric[] = [];
  if (session.target_count !== null) {
    targets.push({
      key: "target",
      label: "Target",
      value: `${session.target_count} cards`,
    });
  }
  const coverage = sessionCoverage(session);
  if (coverage) {
    targets.push(
      {
        key: "effective-target",
        label: "Effective target",
        value: `${coverage.effective_target}`,
      },
      {
        key: "allocated",
        label: "Allocated",
        value: `${coverage.allocated}`,
      },
    );
    if (coverage.unallocated > 0) {
      targets.push({
        key: "unallocated",
        label: "Unallocated",
        value: `${coverage.unallocated}`,
      });
    }
    if (coverage.learning > 0) {
      targets.push({
        key: "learning-outside",
        label: "Learning outside",
        value: `${coverage.learning}`,
      });
    }
  }
  return targets;
}

/** The allowance note that explains the set's daily-limit behavior. */
export function sessionNote(session: SessionSummaryOut): string | null {
  if (session.mode === "filtered") {
    return "Filtered set: daily allowances are bypassed.";
  }
  if (sessionCoverage(session)) {
    return "Weighted set: reviews claim normal allowances.";
  }
  return null;
}
