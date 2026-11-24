import type { CreateExamPlan, ExamPlanOut } from "@fsrs-cards/api-client";

import {
  buildCapPlan,
  effectiveStudyDays,
  localTodayISO,
  planStartInstant,
  validateWindow,
  windowDays,
} from "./examCalendarMath";

export { MAX_DAILY_ATTEMPTS } from "./examCalendarMath";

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

export interface PlannerScenarioInput {
  examAt: string;
  startDay: string;
  dailyAttemptCap: string;
  totalAttemptCap?: string;
  weekdayCaps?: readonly string[];
  dayCaps?: Readonly<Record<string, string>>;
  offDays?: ReadonlySet<string> | readonly string[];
  presetIds?: string;
  cardIds?: string;
  tags?: string;
  excludeCardIds?: string;
  optimizer: "greedy" | "monte_carlo";
  deckIds: string[];
  personalizedModel?: boolean;
  gradeModelArtifactId?: string | null;
  dayStartHour?: number;
  now?: Date;
}

export type PlanRequestResult =
  | { ok: true; body: CreateExamPlan }
  | { ok: false; error: string };

function asDaySet(
  days: PlannerScenarioInput["offDays"],
): Set<string> {
  if (days === undefined) {
    return new Set();
  }
  return days instanceof Set ? new Set(days) : new Set(days);
}

/**
 * Build the create request from the calendar state.
 *
 * Off days are sent as blackout dates and the allowed-study-date whitelist is
 * left empty, so the optimizer plans every day in the window except the ones
 * the user marked. A weekday pattern or per-day override is expanded into the
 * complete day-to-cap map the optimizer requires.
 */
export function buildCreateExamPlan(
  input: PlannerScenarioInput,
): PlanRequestResult {
  const now = input.now ?? new Date();
  const dayStartHour = input.dayStartHour ?? 4;
  const todayDay = localTodayISO(now);
  const window = validateWindow(
    input.startDay,
    input.examAt,
    todayDay,
    dayStartHour,
  );
  const firstError = window.errors[0];
  if (window.examDay === null || firstError !== undefined) {
    return {
      ok: false,
      error: firstError ?? "Choose a valid exam window.",
    };
  }
  const off = asDaySet(input.offDays);
  const studyDays = effectiveStudyDays(
    window.startDay,
    window.examDay,
    off,
  );
  if (studyDays.length === 0) {
    return {
      ok: false,
      error:
        "Every day in the revision window is marked off. Leave at least one study day.",
    };
  }
  const caps = buildCapPlan({
    effectiveDays: studyDays,
    dailyCap: input.dailyAttemptCap,
    weekdayCaps: input.weekdayCaps,
    dayCaps: input.dayCaps,
  });
  if (!caps.ok) {
    return caps;
  }
  const examAt = toIsoInstant(input.examAt);
  const planStartAt = planStartInstant(
    window.startDay,
    dayStartHour,
    now,
  );
  if (examAt === null || planStartAt === null) {
    return { ok: false, error: "Choose a valid exam date and time." };
  }
  const blackoutDates = windowDays(
    window.startDay,
    window.examDay,
  ).filter((day) => off.has(day));
  return {
    ok: true,
    body: {
      exam_at: examAt,
      plan_start_at: planStartAt,
      daily_attempt_cap: caps.dailyCap,
      daily_attempt_caps: caps.map,
      total_attempt_cap: parseOptionalInt(input.totalAttemptCap ?? ""),
      allowed_study_dates: null,
      blackout_dates: blackoutDates,
      optimizer: input.optimizer,
      personalized_model: input.personalizedModel ?? false,
      grade_model_artifact_id: input.gradeModelArtifactId ?? null,
      scope: {
        preset_ids: splitCommaList(input.presetIds ?? ""),
        deck_ids: input.deckIds,
        card_ids: splitCommaList(input.cardIds ?? ""),
        tags: splitCommaList(input.tags ?? ""),
        include_new_cards: false,
        exclude_card_ids: splitCommaList(input.excludeCardIds ?? ""),
      },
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

export interface GradeModelSummary {
  mode: string;
  personalized: boolean;
  sufficient: boolean;
  modelId: string | null;
  modelVersion: string | null;
  source: string | null;
  label: string | null;
  artifactHash: string | null;
  totalObservations: number | null;
  testObservations: number | null;
  reasons: string[];
  warnings: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Parse the optimizer's grade-model selection disclosure. */
export function summarizeGradeModel(value: unknown): GradeModelSummary | null {
  const root = asRecord(value);
  if (root === null) {
    return null;
  }
  const sufficiency = asRecord(root.sufficiency);
  const report = asRecord(root.report);
  const text = (value: unknown): string | null =>
    typeof value === "string" && value !== "" ? value : null;
  return {
    mode: typeof root.mode === "string" ? root.mode : "fallback",
    personalized: root.personalized === true,
    sufficient: root.sufficient === true,
    modelId: text(root.model_id),
    modelVersion: text(root.model_version),
    source: text(root.source) ?? text(report?.source),
    label: text(root.label) ?? text(report?.label),
    artifactHash: text(root.artifact_hash) ?? text(report?.artifact_hash),
    totalObservations: numberOrNull(sufficiency?.total_observations),
    testObservations: numberOrNull(sufficiency?.test_observations),
    reasons: stringList(sufficiency?.reasons),
    warnings: stringList(root.warnings),
  };
}

export type GradeModelNoticeTone =
  | "generic"
  | "experimental"
  | "personalized"
  | "unavailable";

export interface GradeModelNotice {
  tone: GradeModelNoticeTone;
  headline: string;
  details: string[];
}

/** The one-line disclosure the planner shows for the active grade model. */
export function gradeModelNotice(
  summary: GradeModelSummary | null,
): GradeModelNotice | null {
  if (summary === null) {
    return null;
  }
  const unavailable = summary.warnings.some((warning) =>
    warning.startsWith("personalized_model_unavailable"),
  );
  if (!summary.personalized) {
    if (unavailable) {
      return {
        tone: "unavailable",
        headline: "Personalized model unavailable; generic preset active",
        details: summary.warnings,
      };
    }
    return {
      tone: "generic",
      headline: "Generic preset active",
      details: [
        "Personalized fitting is off. The optimizer uses the generic FSRS 6.6.2 profile.",
      ],
    };
  }
  const model = [summary.modelId, summary.modelVersion]
    .filter((part): part is string => part !== null && part !== "")
    .join(" ");
  const observed =
    summary.totalObservations === null
      ? null
      : `${summary.totalObservations} eligible observations`;
  const provenance = [
    summary.label === null ? null : `Label ${summary.label}`,
    summary.source === null ? null : `source ${summary.source}`,
    summary.artifactHash === null
      ? null
      : `artifact ${summary.artifactHash.slice(0, 12)}…`,
  ].filter((part): part is string => part !== null);
  if (!summary.sufficient) {
    return {
      tone: "experimental",
      headline: "Experimental: small sample",
      details: [
        "Personalized model active by your opt-in, but the sample is below the sufficiency guardrail:",
        ...summary.reasons,
        ...(provenance.length === 0 ? [] : [provenance.join(" · ")]),
      ],
    };
  }
  return {
    tone: "personalized",
    headline: "Personalized model active",
    details: [
      model === "" ? "Fitted from your review history." : `Model ${model}.`,
      observed ?? "Fitted from your reset-safe review history.",
      summary.testObservations === null
        ? ""
        : `${summary.testObservations} observations held out for the test split.`,
      provenance.join(" · "),
    ].filter((detail) => detail !== ""),
  };
}
