/**
 * Pure model for the Review panel's pre-flight summary.
 *
 * The summary is a view over the data the panel already loads: the active
 * session (`SessionStateOut`) or the sessionless stream (`ReviewStreamOut`).
 * It never writes and never creates a session.
 */

import type {
  ReviewStreamOut,
  SessionStateOut,
  SessionSummaryOut,
} from "@fsrs-cards/api-client";

import type { AdHocReviewMode } from "../../shell/adHocReview";
import { describeSessionScope, type DeckLabelLookup } from "../../shell/sessionLabel";
import type { ReviewScope } from "../../shell/reviewScope";
import {
  streamCountSegments,
  type StreamCountTone,
} from "./reviewStream";

export interface SummaryCount {
  key: string;
  label: string;
  value: number;
  tone?: StreamCountTone;
}

export interface SummaryMetric {
  key: string;
  label: string;
  value: string;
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

export interface WorkloadScope {
  deckId: string | null;
  query: string | null;
}

export interface AdHocSummary {
  label: string;
  mode: AdHocReviewMode;
}

export interface ReviewSummaryModel {
  title: string;
  origin: string;
  counts: SummaryCount[];
  limits: SummaryMetric[];
  targets: SummaryMetric[];
  note: string | null;
  workloadScope: WorkloadScope | null;
  hasItems: boolean;
}

const SESSION_ORIGINS: Record<string, string> = {
  normal: "Session",
  filtered: "Filtered set",
  weighted: "Weighted set",
};

const STREAM_COUNT_LABELS: Record<StreamCountTone, string> = {
  due: "Due",
  learning: "Learning",
  review: "Review",
  new: "New",
};

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Pending session items by card state: New, Learning (incl. relearning), Review. */
export function pendingStateCounts(state: SessionStateOut): SummaryCount[] {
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

/** A scope the Overview stats endpoint can answer, or null when it cannot. */
export function summaryWorkloadScope(
  mode: "session" | "stream",
  state: SessionStateOut | null,
  deckScope: ReviewScope,
): WorkloadScope | null {
  if (mode === "stream") {
    return { deckId: deckScope.deckId, query: null };
  }
  if (!state) {
    return null;
  }
  const scope = state.session.scope;
  const query =
    typeof scope.query === "string" && scope.query.trim() !== ""
      ? scope.query.trim()
      : null;
  const deckIds = stringList(scope.deck_ids);
  if (query) {
    // A multi-deck query would make the Overview estimate broader than the set.
    return deckIds.length > 1
      ? null
      : { deckId: deckIds[0] ?? null, query };
  }
  if (deckIds.length === 1) {
    return { deckId: deckIds[0]!, query: null };
  }
  return null;
}

export function emptySummaryMessage(
  mode: "session" | "stream",
  state: SessionStateOut | null,
  deckScope: ReviewScope,
  adHoc?: AdHocSummary | null,
): string {
  if (adHoc) {
    if (adHoc.mode === "cram") {
      return "No cards in this Cram scope.";
    }
    if (adHoc.mode === "forced") {
      return "No cards match this forced review.";
    }
    return "Nothing is due in this scope. Try Forced review to include learning not reviewed today and all new cards.";
  }
  if (mode === "stream") {
    return deckScope.deckId
      ? `Nothing is due in ${deckScope.label}.`
      : "Nothing is due today.";
  }
  if (state) {
    return state.counts.remaining > 0
      ? `This session is ${state.session.status} with ${state.counts.remaining} planned cards.`
      : "No cards are left in this session.";
  }
  return "Nothing is due today.";
}

export function buildReviewSummary(input: {
  mode: "session" | "stream";
  state: SessionStateOut | null;
  stream: ReviewStreamOut | null;
  deckScope: ReviewScope;
  deckLabel?: DeckLabelLookup;
  adHoc?: AdHocSummary | null;
}): ReviewSummaryModel {
  const { mode, state, stream, deckScope, deckLabel, adHoc } = input;

  if (mode === "session" && state) {
    const session = state.session;
    const settings = session.settings as {
      new_limit?: unknown;
      review_limit?: unknown;
    };
    const newLimit = numberOrNull(settings.new_limit);
    const reviewLimit = numberOrNull(settings.review_limit);
    const counts: SummaryCount[] = [
      { key: "remaining", label: "Remaining", value: state.counts.remaining },
      { key: "reviewed", label: "Reviewed", value: state.counts.reviewed },
      { key: "planned", label: "Planned", value: state.counts.planned },
    ];
    if (state.counts.skipped > 0) {
      counts.push({
        key: "skipped",
        label: "Dropped",
        value: state.counts.skipped,
      });
    }
    counts.push(...pendingStateCounts(state));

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

    const note =
      session.mode === "filtered"
        ? "Filtered set: daily allowances are bypassed."
        : coverage
          ? "Weighted set: reviews claim normal allowances."
          : null;

    return {
      title: describeSessionScope(session.scope, deckLabel),
      origin: SESSION_ORIGINS[session.mode] ?? "Session",
      counts,
      limits,
      targets,
      note,
      workloadScope: summaryWorkloadScope(mode, state, deckScope),
      hasItems: state.counts.remaining > 0 || state.counts.planned > 0,
    };
  }

  const streamCounts = stream?.counts;
  const counts: SummaryCount[] = streamCounts
    ? streamCountSegments(streamCounts).map((segment) => ({
        key: segment.tone,
        label: STREAM_COUNT_LABELS[segment.tone],
        value: segment.value,
        tone: segment.tone,
      }))
    : [];
  const origin = adHoc
    ? adHoc.mode === "cram"
      ? "Cram"
      : adHoc.mode === "forced"
        ? "Ad-hoc review (forced)"
        : "Ad-hoc review"
    : "Stream";
  const note = adHoc
    ? adHoc.mode === "cram"
      ? "Cram: only the first grade today changes the schedule; repeats are practice only."
      : adHoc.mode === "forced"
        ? "Forced review: daily limits are bypassed."
        : "Standard review: daily limits apply."
    : "Available counts already reflect today's preset limits.";
  return {
    title: adHoc?.label ?? (deckScope.deckId ? deckScope.label : "All decks"),
    origin,
    counts,
    limits: [],
    targets: [],
    note,
    workloadScope: adHoc
      ? null
      : summaryWorkloadScope(mode, state, deckScope),
    hasItems: (streamCounts?.total ?? 0) > 0,
  };
}
