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

export const MAX_DAILY_ATTEMPTS = 10_000;

const CAP_ENTRY = /^(\d{4}-\d{2}-\d{2})\s*=\s*(\d+)$/;

function isRealDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export type DailyAttemptCapsResult =
  | { ok: true; caps: Record<string, number> | null }
  | { ok: false; error: string };

/**
 * Parse `YYYY-MM-DD=count` entries separated by newlines or commas.
 *
 * The optimizer treats the map as a complete day-to-cap schedule, not sparse
 * overrides: every effective study day needs an entry. This parser only checks
 * the format; the server reports a missing day with a 422 naming it.
 */
export function parseDailyAttemptCaps(value: string): DailyAttemptCapsResult {
  const entries = value
    .split(/\r?\n|,/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (entries.length === 0) {
    return { ok: true, caps: null };
  }
  const caps: Record<string, number> = {};
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry === undefined) {
      continue;
    }
    const match = CAP_ENTRY.exec(entry);
    if (match === null) {
      return {
        ok: false,
        error: `Per-date caps: entry ${index + 1} must be YYYY-MM-DD=count.`,
      };
    }
    const date = match[1];
    const rawCount = match[2];
    if (date === undefined || rawCount === undefined) {
      return {
        ok: false,
        error: `Per-date caps: entry ${index + 1} must be YYYY-MM-DD=count.`,
      };
    }
    if (!isRealDate(date)) {
      return {
        ok: false,
        error: `Per-date caps: ${date} is not a real date.`,
      };
    }
    const count = Number(rawCount);
    if (count < 0 || count > MAX_DAILY_ATTEMPTS) {
      return {
        ok: false,
        error: `Per-date caps: ${date} must be between 0 and ${MAX_DAILY_ATTEMPTS}.`,
      };
    }
    if (Object.prototype.hasOwnProperty.call(caps, date)) {
      return {
        ok: false,
        error: `Per-date caps: duplicate date ${date}.`,
      };
    }
    caps[date] = count;
  }
  return { ok: true, caps };
}

export interface CreateExamPlanInput {
  examAt: string;
  dailyAttemptCap: string;
  dailyAttemptCaps?: string;
  totalAttemptCap?: string;
  allowedStudyDates?: string;
  blackoutDates?: string;
  presetIds?: string;
  cardIds?: string;
  tags?: string;
  excludeCardIds?: string;
  optimizer: "greedy" | "monte_carlo";
  deckIds: string[];
  personalizedModel?: boolean;
}

export function buildCreateExamPlan(
  input: CreateExamPlanInput,
): CreateExamPlan | null {
  const examAt = toIsoInstant(input.examAt);
  if (examAt === null) {
    return null;
  }
  const perDate = parseDailyAttemptCaps(input.dailyAttemptCaps ?? "");
  const caps = perDate.ok ? perDate.caps : null;
  return {
    exam_at: examAt,
    plan_start_at: null,
    daily_attempt_cap: caps === null ? parseOptionalInt(input.dailyAttemptCap) : null,
    daily_attempt_caps: caps,
    total_attempt_cap: parseOptionalInt(input.totalAttemptCap ?? ""),
    allowed_study_dates: parseDateList(input.allowedStudyDates ?? ""),
    blackout_dates: parseDateList(input.blackoutDates ?? "") ?? [],
    optimizer: input.optimizer,
    personalized_model: input.personalizedModel ?? false,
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
