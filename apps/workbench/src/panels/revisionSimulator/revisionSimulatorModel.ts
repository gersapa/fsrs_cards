/**
 * Form, request, and result logic behind the Revision Simulator panel.
 *
 * The backend owns every calculation and the shipped defaults document. This
 * module only mirrors FSRS2000's editable scenario so the pane can build a
 * request, validate it, and render the returned result.
 */

import type {
  RevisionSimulationDefaultsOut,
  RevisionSimulationJobOut,
} from "@fsrs-cards/api-client";

import { profileStorage } from "../../shell/profileStorage";

export type SimulatorSource = "profile" | "synthetic";
export type SimulatorTab = "forward" | "backward";
export type RevisionGoal = "workload" | "start" | "catch_up" | "intake" | "frontier";
export type RevisionMode = "protect_a" | "protect_ab" | "protect_ab_maximize_c";
export type AbsencePattern = "both" | "scattered" | "final";

export const STRATEGY_IDS = [
  "no_reviews",
  "regular_fsrs",
  "fsrs_plus_optimized",
  "fully_optimized",
] as const;

export const STRATEGY_LABELS: Record<string, string> = {
  no_reviews: "No revision",
  regular_fsrs: "Regular FSRS",
  fsrs_plus_optimized: "Regular + optimized spare capacity",
  fully_optimized: "Fully optimized",
};

export const TIER_NAMES = ["A · Vital", "B · High-Yield", "C · Testable"];
export const CARD_STRATEGIES = ["regular_fsrs", "fully_optimized"] as const;
export const STORAGE_FORM = "fsrs-cards.revision-simulator.form.v2";
export const STORAGE_RESULT = "fsrs-cards.revision-simulator.result.v2";
export const STORAGE_JOB = "fsrs-cards.revision-simulator.job.v2";
export const MAX_COLLECTION_SIZE = 200_000;

export type PreRevisionStrategy = "no_study" | "regular_fsrs";

export interface PreRevisionAssumption {
  requested: PreRevisionStrategy;
  effective: PreRevisionStrategy;
  status: string;
  applied: boolean;
  from: string | null;
  to: string | null;
  daily_attempt_cap: number | null;
  new_cards_per_day: number | null;
  note: string | null;
}

export interface TierForm {
  size: number;
  unseen_count: number;
  floor: number | null;
  weight: number;
  stability: number;
  difficulty: number;
  new_goal: number;
  coverage: number;
  extra: boolean;
}

export interface ReverseForm {
  goal: RevisionGoal;
  workload_search: "automatic" | "manual" | "full_scan";
  workload_min: number;
  workload_max: number;
  daily_caps: string;
  start_search: "automatic" | "manual" | "full_scan";
  start_min: number;
  start_max: number;
  days_before_exam: string;
  frontier_mode: "fixed_start" | "fixed_cap" | "manual";
  frontier_date: string;
  frontier_cap: number;
  as_of: string;
  missed_dates: string;
  intake_search: "automatic" | "manual" | "full_scan";
  intake_min: number;
  intake_max: number;
  new_caps: string;
}

export interface SimulatorForm {
  source: SimulatorSource;
  collection_size: number;
  exam: string;
  zone: string;
  days: number;
  cap: number | null;
  total: number;
  minutes: number;
  duration: number;
  blackout: number;
  sunday: boolean;
  dates: string;
  overrides: string;
  mode: RevisionMode;
  admit: "none" | "capped" | "optimizer_decides";
  new_cap: number;
  regular_new: number;
  pre_revision: PreRevisionStrategy;
  protection_timing: "day_one" | "planner";
  timing_search: "soo" | "full_scan";
  follow_up_depth: 0 | 1 | 2;
  reserve: number;
  strategies: string[];
  missed_mode: "days" | "percent";
  missed: number;
  missed_percent: number;
  pattern: AbsencePattern;
  rollouts: number;
  required_success: number;
  seed: number;
  vital_relearning_after: number | "immediate";
  high_yield_relearning_after: number | "immediate";
  testable_relearning_after: number | "immediate";
  recall_at: string;
  retention: number;
  model: "profile" | "good";
  learning: string;
  relearning: string;
  branch_one: number;
  branch_two: number;
  tiers: [TierForm, TierForm, TierForm];
  reverse: ReverseForm;
  workers: 1 | 4 | 8;
}

export type SimulatorConfig = Record<string, unknown> & {
  tiers: Array<Record<string, unknown>>;
  strategies: string[];
  reverse?: Record<string, unknown>;
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asTier(value: unknown): TierForm {
  const source = (value ?? {}) as Partial<TierForm>;
  return {
    size: numberOr(source.size, 0),
    unseen_count: numberOr(source.unseen_count, 0),
    floor: source.floor === null ? null : numberOr(source.floor, 0),
    weight: numberOr(source.weight, 1),
    stability: numberOr(source.stability, 100),
    difficulty: numberOr(source.difficulty, 5),
    new_goal: numberOr(source.new_goal, 0),
    coverage: numberOr(source.coverage, 0),
    extra: source.extra === true,
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function depthOf(value: unknown): 0 | 1 | 2 {
  return value === 1 || value === 2 ? value : 0;
}

function preRevisionStrategy(value: unknown): PreRevisionStrategy {
  return value === "no_study" || value === "regular_fsrs"
    ? value
    : "regular_fsrs";
}

function reverseFrom(value: unknown): ReverseForm {
  const source = (value ?? {}) as Partial<ReverseForm>;
  const caps = Array.isArray(source.daily_caps)
    ? (source.daily_caps as number[]).join(", ")
    : stringOr(source.daily_caps, "100, 200, 400");
  const days = Array.isArray(source.days_before_exam)
    ? (source.days_before_exam as number[]).join(", ")
    : stringOr(source.days_before_exam, "2, 4, 6");
  const newCaps = Array.isArray(source.new_caps)
    ? (source.new_caps as number[]).join(", ")
    : stringOr(source.new_caps, "0, 25, 50");
  return {
    goal: (source.goal ?? "workload") as RevisionGoal,
    workload_search: source.workload_search ?? "automatic",
    workload_min: numberOr(source.workload_min, 0),
    workload_max: numberOr(source.workload_max, 200),
    daily_caps: caps,
    start_search: source.start_search ?? "automatic",
    start_min: numberOr(source.start_min, 1),
    start_max: numberOr(source.start_max, 30),
    days_before_exam: days,
    frontier_mode: source.frontier_mode ?? "fixed_start",
    frontier_date: stringOr(source.frontier_date, ""),
    frontier_cap: numberOr(source.frontier_cap, 0),
    as_of: stringOr(source.as_of, ""),
    missed_dates: stringOr(source.missed_dates, ""),
    intake_search: source.intake_search ?? "automatic",
    intake_min: numberOr(source.intake_min, 0),
    intake_max: numberOr(source.intake_max, 50),
    new_caps: newCaps,
  };
}

export function formFromConfig(
  config: Record<string, unknown>,
  source: SimulatorSource,
  workers: 1 | 4 | 8 = 8,
): SimulatorForm {
  const tiers = (Array.isArray(config.tiers) ? config.tiers : [])
    .slice(0, 3)
    .map(asTier) as TierForm[];
  while (tiers.length < 3) {
    tiers.push(asTier(undefined));
  }
  const reverse = (config.reverse ?? {}) as Record<string, unknown>;
  return {
    source,
    collection_size: numberOr(config.collection_size, 20000),
    exam: stringOr(config.exam, "2027-10-14T08:30"),
    zone: stringOr(config.zone, "America/Denver"),
    days: numberOr(config.days, 10),
    cap: config.cap === null ? null : numberOr(config.cap, 200),
    total: numberOr(config.total, 0),
    minutes: numberOr(config.minutes, 0),
    duration: numberOr(config.duration, 12),
    blackout: numberOr(config.blackout, 0),
    sunday: config.sunday === true,
    dates: stringOr(config.dates, ""),
    overrides: stringOr(config.overrides, ""),
    mode: (config.mode ?? "protect_ab_maximize_c") as RevisionMode,
    admit: (config.admit ?? "optimizer_decides") as SimulatorForm["admit"],
    new_cap: numberOr(config.new_cap, 0),
    regular_new: numberOr(config.regular_new, 50),
    pre_revision:
      config.pre_revision === "no_study" || config.pre_revision === "regular_fsrs"
        ? config.pre_revision
        : preRevisionStrategy(reverse.pre_revision),
    protection_timing: (config.protection_timing ?? "planner") as SimulatorForm["protection_timing"],
    timing_search: (config.timing_search ?? "soo") as SimulatorForm["timing_search"],
    follow_up_depth: depthOf(config.follow_up_depth),
    reserve: numberOr(config.reserve, 100),
    strategies: Array.isArray(config.strategies)
      ? (config.strategies as string[]).filter((key) => key in STRATEGY_LABELS)
      : [...STRATEGY_IDS],
    missed_mode: (config.missed_mode ?? "days") as SimulatorForm["missed_mode"],
    missed: numberOr(config.missed, 0),
    missed_percent: numberOr(config.missed_percent, 0),
    pattern: (config.pattern ?? "both") as AbsencePattern,
    rollouts: numberOr(config.rollouts, 1),
    required_success: numberOr(config.required_success, 100),
    seed: numberOr(config.seed, 194),
    vital_relearning_after: config.vital_relearning_after === "immediate"
      ? "immediate"
      : numberOr(config.vital_relearning_after, 0),
    high_yield_relearning_after: config.high_yield_relearning_after === "immediate"
      ? "immediate"
      : numberOr(config.high_yield_relearning_after, 0),
    testable_relearning_after: config.testable_relearning_after === "immediate"
      ? "immediate"
      : numberOr(config.testable_relearning_after, 0),
    recall_at: stringOr(config.recall_at, ""),
    retention: numberOr(config.retention, 80),
    model: (config.model ?? "profile") as SimulatorForm["model"],
    learning: stringOr(config.learning, "10m, 2h"),
    relearning: stringOr(config.relearning, "10m"),
    branch_one: numberOr(config.branch_one, 5),
    branch_two: numberOr(config.branch_two, 5),
    tiers: [tiers[0]!, tiers[1]!, tiers[2]!],
    reverse: reverseFrom(config.reverse),
    workers: workerCount(config.scoring_workers, workers),
  };
}

function workerCount(
  configured: unknown,
  fallback: 1 | 4 | 8,
): 1 | 4 | 8 {
  if (configured === 1 || configured === 4 || configured === 8) {
    return configured;
  }
  return fallback === 1 || fallback === 4 ? fallback : 8;
}

export function defaultForm(
  defaults: RevisionSimulationDefaultsOut,
  source: SimulatorSource,
): SimulatorForm {
  const config =
    source === "profile" && defaults.profile_available
      ? (defaults.profile as Record<string, unknown>)
      : (defaults.synthetic as Record<string, unknown>);
  return formFromConfig(config, source, defaults.default_scoring_workers as 1 | 4 | 8);
}

export function tierSplit(
  collectionSize: number,
  unseenPercent: number,
): Array<{ size: number; unseen_count: number }> {
  const total = Math.max(0, Math.trunc(collectionSize));
  const shares = [1, 3, 4].map((weight) => total * weight);
  const counts = shares.map((share) => Math.floor(share / 8));
  const remainders = shares.map((share) => share % 8);
  const order = [0, 1, 2].sort((a, b) => (remainders[b] ?? 0) - (remainders[a] ?? 0));
  let unassigned = total - counts.reduce((sum, count) => sum + count, 0);
  for (const index of order) {
    if (unassigned <= 0) {
      break;
    }
    counts[index] = (counts[index] ?? 0) + 1;
    unassigned -= 1;
  }
  return counts.map((count) => {
    const scaled = count * unseenPercent;
    const whole = Math.floor(scaled / 100);
    const remainder = scaled % 100;
    const unseen = whole + (remainder > 50 || (remainder === 50 && whole % 2 === 1) ? 1 : 0);
    return { size: count - unseen, unseen_count: unseen };
  });
}

export function redistributeTiers(form: SimulatorForm, unseenPercent: number): SimulatorForm {
  const split = tierSplit(form.collection_size, unseenPercent);
  return {
    ...form,
    tiers: form.tiers.map((tier, index) => ({
      ...tier,
      size: split[index]!.size,
      unseen_count: split[index]!.unseen_count,
    })) as SimulatorForm["tiers"],
  };
}

function splitNumbers(value: string): number[] {
  const parts = value.trim().split(/[\s,]+/).filter(Boolean);
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) {
    throw new Error("Enter candidate whole numbers separated by commas or spaces.");
  }
  return parts.map(Number);
}

function splitDates(value: string): string[] {
  return value.trim().split(/[\s,]+/).filter(Boolean);
}

export function reverseRequest(form: SimulatorForm): Record<string, unknown> {
  const reverse = form.reverse;
  const value: Record<string, unknown> = { goal: reverse.goal };
  if (reverse.goal === "workload" || reverse.goal === "catch_up") {
    value.workload_search = reverse.workload_search;
    if (reverse.workload_search === "manual") {
      value.daily_caps = splitNumbers(reverse.daily_caps);
    }
    if (reverse.workload_search === "full_scan") {
      if (reverse.workload_max < reverse.workload_min) {
        throw new Error("Enter whole-number daily caps with the last cap at or above the first.");
      }
      value.workload_min = reverse.workload_min;
      value.workload_max = reverse.workload_max;
    }
  }
  if (reverse.goal === "start") {
    value.start_search = reverse.start_search;
    if (reverse.start_search === "manual") {
      value.days_before_exam = splitNumbers(reverse.days_before_exam);
    } else {
      value.start_max = reverse.start_max;
      if (reverse.start_search === "full_scan") {
        value.start_min = reverse.start_min;
      }
    }
  }
  if (reverse.goal === "frontier") {
    value.frontier_mode = reverse.frontier_mode;
    if (reverse.frontier_mode === "manual") {
      value.daily_caps = splitNumbers(reverse.daily_caps);
      value.days_before_exam = splitNumbers(reverse.days_before_exam);
    } else if (reverse.frontier_mode === "fixed_start") {
      if (!reverse.frontier_date) {
        throw new Error("Choose a revision start date.");
      }
      value.frontier_date = reverse.frontier_date;
    } else {
      if (reverse.frontier_cap < 0) {
        throw new Error("Enter a nonnegative whole-number daily revision cap.");
      }
      value.frontier_cap = reverse.frontier_cap;
      value.start_max = reverse.start_max;
    }
  }
  if (reverse.goal === "catch_up") {
    if (!reverse.as_of) {
      throw new Error("Choose the catch-up date.");
    }
    value.as_of = reverse.as_of;
    value.missed_dates = splitDates(reverse.missed_dates);
  }
  if (reverse.goal === "intake") {
    value.intake_search = reverse.intake_search;
    if (reverse.intake_search === "manual") {
      value.new_caps = splitNumbers(reverse.new_caps);
    }
    if (reverse.intake_search === "full_scan") {
      if (reverse.intake_max < reverse.intake_min) {
        throw new Error("Enter whole-number new-card limits with the last limit at or above the first.");
      }
      value.intake_min = reverse.intake_min;
      value.intake_max = reverse.intake_max;
    }
  }
  return value;
}

export function buildRequest(
  form: SimulatorForm,
  tab: SimulatorTab,
): SimulatorConfig {
  const tiers = form.tiers.map((tier) => ({
    size: tier.size,
    unseen_count: tier.unseen_count,
    floor: tier.floor,
    weight: tier.weight,
    stability: tier.stability,
    difficulty: tier.difficulty,
    new_goal: tier.new_goal,
    coverage: tier.coverage,
    extra: tier.extra,
  }));
  const total = tiers.reduce((sum, tier) => sum + tier.size + tier.unseen_count, 0);
  if (total !== form.collection_size) {
    throw new Error(
      `Tier A, B and C must add to ${formatNumber(form.collection_size)} cards.`,
    );
  }
  if (!(form.retention > 0 && form.retention < 100)) {
    throw new Error("FSRS scheduling target must be above 0% and below 100%.");
  }
  if (tab === "forward" && !form.strategies.length) {
    throw new Error("Select at least one strategy.");
  }
  if (
    form.tiers.some(
      (tier) => tier.new_goal > 0 && (!tier.extra || form.admit === "none"),
    )
  ) {
    throw new Error("Enable new starts for each tier with a new-card recall goal.");
  }
  const config: SimulatorConfig = {
    collection_size: form.collection_size,
    exam: form.exam,
    zone: form.zone,
    days: form.days,
    cap: form.cap,
    total: form.total,
    minutes: form.minutes,
    duration: form.duration,
    blackout: form.blackout,
    sunday: form.sunday,
    dates: form.dates,
    overrides: form.overrides,
    mode: form.mode,
    admit: form.admit,
    new_cap: form.new_cap,
    regular_new: form.regular_new,
    pre_revision: form.pre_revision,
    protection_timing: form.protection_timing,
    timing_search: form.timing_search,
    follow_up_depth: form.follow_up_depth,
    reserve: form.reserve,
    strategies: [...form.strategies],
    missed_mode: form.missed_mode,
    missed: form.missed,
    missed_percent: form.missed_percent,
    pattern: form.pattern,
    rollouts: form.rollouts,
    required_success: form.required_success,
    scoring_workers: form.workers,
    seed: form.seed,
    vital_relearning_after: form.vital_relearning_after,
    high_yield_relearning_after: form.high_yield_relearning_after,
    testable_relearning_after: form.testable_relearning_after,
    recall_at: form.recall_at,
    retention: form.retention,
    model: form.model,
    learning: form.learning,
    relearning: form.relearning,
    branch_one: form.branch_one,
    branch_two: form.branch_two,
    tiers,
  };
  if (tab === "backward") {
    config.reverse = reverseRequest(form);
  }
  return config;
}

export interface Forecast {
  pattern: string;
  extra_misses: number;
  rollouts: number;
  attempts: number;
  recalls: number[];
  joint_success: number;
  joint_success_with_c_target?: number | null;
  tiers: Array<{
    existing: Cohort;
    new: Cohort;
    untouched_cards: number;
    eligible_cards: number;
    existing_protected: boolean;
    new_requirement: Requirement | null;
    coverage_requirement: Requirement | null;
  }>;
}

export interface Cohort {
  cards: number;
  expected_recalls: number;
  target_cards: number | null;
  shortfall_cards: number | null;
  success_fraction: number | null;
  status: string;
}

export interface Requirement {
  expected_recalls: number;
  target_cards: number;
  status: string;
}

export interface StrategyResult {
  policy: Record<string, number | null> | null;
  forecasts: Forecast[];
  passed_validation?: boolean;
  seconds?: number;
}

export interface CardComparison {
  rollouts: number;
  sample_seed: number;
  example_seed: number;
  start: string;
  exam: string;
  tiers: Array<{
    regular_fsrs: { cards: number; expected_recalls: number; attempts: number };
    fully_optimized: { cards: number; expected_recalls: number; attempts: number };
  }>;
  cards: Array<{
    id: string;
    tier: number;
    starting_recall: number;
    stability_days: number;
    difficulty: number;
    original_due: string | null;
    strategies: Record<
      (typeof CARD_STRATEGIES)[number],
      {
        recall: number;
        attempts: number;
        days_since_review: number;
        timeline: {
          points: Array<[string, number]>;
          attempts: Array<{
            at: string;
            state: string;
            rating: string;
            before: number;
            after: number;
          }>;
        };
      }
    >;
  }>;
}

export interface ForwardResult {
  config: SimulatorConfig;
  source: SimulatorSource;
  requested_source: SimulatorSource;
  notice: string | null;
  synthetic: boolean;
  initial: Array<{ existing: number; unseen: number }>;
  study_days: string[];
  engine: string;
  grade_model: string;
  candidates: number | null;
  seed: number;
  results: Record<string, StrategyResult>;
  pre_revision?: {
    strategy: string;
    from: string;
    to: string;
    daily_attempt_cap: number | null;
    new_cards_per_day: number;
  } | null;
  pre_revision_assumption?: PreRevisionAssumption | null;
  starting_recall: {
    at: string;
    expected_recalls: number[];
    reviewed_cards: number[];
    scheduling_target: number;
  } | null;
  no_study_projection: {
    at: string;
    expected_recalls: number[];
    reviewed_cards: number[];
  } | null;
  effective_inputs: Record<string, unknown> | null;
  snapshot_fingerprint: string | null;
  card_comparison: CardComparison | null;
}

export interface ReversePoint {
  candidate: number;
  calendar_days_before_exam: number;
  daily_cap: number | null;
  usable_days: number;
  attempts_per_day: number | null;
  new_starts: number | null;
  passed: boolean;
  best: boolean;
  unavailable_reason: string | null;
  forecasts: Forecast[];
}

export interface ReverseResult {
  config: SimulatorConfig;
  source: SimulatorSource;
  requested_source: SimulatorSource;
  notice: string | null;
  goal: RevisionGoal;
  searches: Array<{ status: string; points: ReversePoint[] }>;
  history: { as_of: string; attempts: number; attended: string[]; missed: string[] } | null;
  workload: {
    method: string;
    estimated_cap: number | null;
    validation_cap: number | null;
  } | null;
  start_search: { method: string } | null;
  frontier_mode: string | null;
  intake_search: { method: string } | null;
  prior_daily_cap: number | null;
  additional_daily_capacity: number | null;
  pre_revision_assumption?: PreRevisionAssumption | null;
  effective_inputs: Record<string, unknown> | null;
}

export type SimulatorResult = ForwardResult | ReverseResult;

export function isReverseResult(result: SimulatorResult): result is ReverseResult {
  return Array.isArray((result as ReverseResult).searches);
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
}

export function preRevisionSummary(
  assumption: PreRevisionAssumption | null | undefined,
): string | null {
  if (!assumption) {
    return null;
  }
  const cap =
    assumption.daily_attempt_cap === null
      ? "no daily cap"
      : `${formatNumber(assumption.daily_attempt_cap)} attempts/day`;
  const newCards =
    assumption.new_cards_per_day === null
      ? ""
      : ` · ${formatNumber(assumption.new_cards_per_day)} new/day`;
  switch (assumption.status) {
    case "projected":
      return `Regular FSRS assumed before revision · ${cap}${newCards}`;
    case "no_study":
      return "No study assumed before revision · collection held at today's state";
    case "synthetic":
      return "Before revision: no study gap (synthetic starts at the revision window)";
    case "not_applicable":
      return "Before revision: no study gap to project";
    case "search":
      return assumption.effective === "regular_fsrs"
        ? `Regular FSRS assumed before each candidate start · ${cap}${newCards}`
        : "No study assumed before each candidate start";
    case "catch_up_fixed":
      return "Catch-up always replays regular FSRS on elapsed days";
    default:
      return assumption.requested === "no_study"
        ? "No study assumed before revision"
        : `Regular FSRS assumed before revision · ${cap}${newCards}`;
  }
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(value);
}

export function formatShare(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(value);
}

export function signedChange(
  value: number | null,
  baseline: number | null,
  asPercent = false,
): string {
  if (value === null || baseline === null) {
    return "—";
  }
  const delta = value - baseline;
  const formatted = asPercent
    ? formatShare(delta)
    : formatNumber(delta);
  return delta > 0 ? `+${formatted}` : formatted;
}

export function recallChangePoints(regular: number, optimized: number): string {
  const points = (optimized - regular) * 100;
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 3,
    signDisplay: "exceptZero",
  }).format(points);
  return `${formatted} pp`;
}

export function dateTime(value: string | null | undefined): string {
  return value ? value.slice(0, 19).replace("T", " ") : "—";
}

export function candidateLabel(
  point: ReversePoint,
  goal: RevisionGoal,
): string {
  if (goal === "start" || goal === "frontier") {
    return `${point.candidate} (${point.calendar_days_before_exam} days before exam)`;
  }
  return `${formatNumber(point.candidate)} ${
    goal === "intake" ? "new cards/day" : "attempts/day"
  }`;
}

export function settingsExport(form: SimulatorForm, tab: SimulatorTab): SimulatorConfig {
  return buildRequest(form, tab);
}

export function defaultSettings(form: SimulatorForm): SimulatorConfig {
  try {
    return buildRequest(form, "backward");
  } catch {
    return buildRequest(form, "forward");
  }
}

export function parseSettingsImport(text: string): Record<string, unknown> {
  const parsed = JSON.parse(text) as Record<string, unknown>;
  if (
    !Array.isArray(parsed.tiers) ||
    parsed.tiers.length !== 3 ||
    !Array.isArray(parsed.strategies)
  ) {
    throw new Error("Invalid settings file.");
  }
  return parsed;
}

export function parseResultImport(text: string): SimulatorResult {
  const parsed = JSON.parse(text) as SimulatorResult;
  if (isReverseResult(parsed)) {
    return parsed;
  }
  const forward = parsed as ForwardResult;
  if (
    !forward.config ||
    !Array.isArray(forward.study_days) ||
    !forward.results ||
    !Object.keys(forward.results).length
  ) {
    throw new Error("Choose a revision results JSON file.");
  }
  return forward;
}

export function downloadJson(name: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export interface StoredForms {
  profile?: SimulatorForm;
  synthetic?: SimulatorForm;
}

function normalizeStoredForm(form: SimulatorForm | undefined): SimulatorForm | undefined {
  return form ? { ...form, follow_up_depth: depthOf(form.follow_up_depth) } : undefined;
}

export function loadStoredForms(): StoredForms {
  try {
    const raw = profileStorage()?.getItem(STORAGE_FORM);
    if (!raw) {
      return {};
    }
    const stored = JSON.parse(raw) as StoredForms;
    return {
      ...stored,
      profile: normalizeStoredForm(stored.profile),
      synthetic: normalizeStoredForm(stored.synthetic),
    };
  } catch {
    return {};
  }
}

export function saveStoredForm(form: SimulatorForm): void {
  try {
    const stored = loadStoredForms();
    stored[form.source] = form;
    profileStorage()?.setItem(STORAGE_FORM, JSON.stringify(stored));
  } catch {
    // Storage is a convenience; import/export is the durable path.
  }
}

export function clearStoredForm(source: SimulatorSource): void {
  try {
    const stored = loadStoredForms();
    delete stored[source];
    profileStorage()?.setItem(STORAGE_FORM, JSON.stringify(stored));
  } catch {
    // Storage is a convenience; import/export is the durable path.
  }
}

export function loadStoredResult(): SimulatorResult | null {
  try {
    const raw = profileStorage()?.getItem(STORAGE_RESULT);
    return raw ? (JSON.parse(raw) as SimulatorResult) : null;
  } catch {
    return null;
  }
}

export function saveStoredResult(result: SimulatorResult): void {
  try {
    profileStorage()?.setItem(STORAGE_RESULT, JSON.stringify(result));
  } catch {
    // A result too large for storage stays available in this session.
  }
}

export function loadStoredJob(): { jobId: string; source: SimulatorSource } | null {
  try {
    const raw = profileStorage()?.getItem(STORAGE_JOB);
    return raw ? (JSON.parse(raw) as { jobId: string; source: SimulatorSource }) : null;
  } catch {
    return null;
  }
}

export function saveStoredJob(job: { jobId: string; source: SimulatorSource } | null): void {
  try {
    if (job) {
      profileStorage()?.setItem(STORAGE_JOB, JSON.stringify(job));
    } else {
      profileStorage()?.removeItem(STORAGE_JOB);
    }
  } catch {
    // Ignore storage failures.
  }
}

export function jobResult(job: RevisionSimulationJobOut): SimulatorResult | null {
  const result = job.result as SimulatorResult | null;
  if (!result) {
    return null;
  }
  return result;
}
