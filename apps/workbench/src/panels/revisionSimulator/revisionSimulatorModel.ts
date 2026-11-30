/**
 * Pure form and request logic behind the Revision Simulator panel.
 *
 * The page edits a synthetic revision request (three tiers, one FSRS preset,
 * an exam window) and submits it to the backend job API. Nothing here reads
 * cards, due dates, or review logs from the library.
 */

import type { RevisionSimulationDefaultsOut } from "@fsrs-cards/api-client";

import { addDays, daysBetween, localTodayISO } from "./examCalendarMath";

export type RevisionMode = "protect_a" | "protect_ab" | "protect_ab_maximize_c";
export type AbsencePattern = "none" | "scattered" | "final" | "both";
export type TimingSearch = "soo" | "full_scan";
export type RevisionSearchGoal =
  | "workload"
  | "start"
  | "catch_up"
  | "intake"
  | "frontier";
export type PreRevisionBasis = "no_study" | "regular_fsrs";
export type SimulatorWorkers = 1 | 4 | 8;
export type SimulatorTab = "forward" | "backward";

export const WORKER_CHOICES: SimulatorWorkers[] = [1, 4, 8];
export const DEFAULT_WORKERS: SimulatorWorkers = 8;
export const MAX_WINDOW_DAYS = 365;
export const MAX_COLLECTION_SIZE = 200_000;
export const STRATEGY_IDS = [
  "NO_REVIEWS",
  "REGULAR_FSRS",
  "FSRS_PLUS_OPTIMIZED",
  "FULLY_OPTIMIZED",
] as const;

export const STORAGE_FORM = "fsrs-cards.revision-simulator.form.v1";
export const STORAGE_JOB = "fsrs-cards.revision-simulator.job.v1";

export interface TierForm {
  studied: number;
  unseen: number;
  stabilityDays: number;
  difficulty: number;
  importanceWeight: number;
  recallTarget: string;
}

export interface ReverseForm {
  goal: RevisionSearchGoal;
  dailyCaps: string;
  daysBeforeExam: string;
  newCaps: string;
  preRevision: PreRevisionBasis;
  missedDates: string;
}

export interface SimulatorForm {
  scenarioId: string;
  subjectId: string;
  startDay: string;
  examDay: string;
  timeZone: string;
  dayStartHour: number;
  dailyAttemptCap: number;
  offDays: string[];
  dayCaps: Record<string, string>;
  tiers: [TierForm, TierForm, TierForm];
  presetId: string;
  parameters: string;
  desiredRetention: number;
  learningSteps: string;
  relearningSteps: string;
  maximumInterval: number;
  enableFuzzing: boolean;
  mode: RevisionMode;
  pattern: AbsencePattern;
  missedFraction: number;
  missedDays: number;
  minimumJointSuccess: number;
  attemptSeconds: number;
  searchRollouts: number;
  validationRollouts: number;
  seed: number;
  timingSearch: TimingSearch;
  newCardMode: "none" | "capped";
  newCardsPerDay: number;
  regularNewPerDay: number;
  allowedNewTiers: number[];
  additionalNewTiers: number[];
  maximizeNewStarts: boolean;
  newMinimumRecalls: [number, number, number];
  coverageMinimumRecalls: [number, number, number];
  fixedProtectionQuota: string;
  reassessVitalRelearning: boolean;
  vitalRelearningAfter: number;
  reassessHighYieldRelearning: boolean;
  highYieldRelearningAfter: number;
  strategies: string[];
  cardSamplePerTier: number;
  reverse: ReverseForm;
  workers: SimulatorWorkers;
}

function tier(
  studied: number,
  recallTarget: string,
  stabilityDays = 120,
  importanceWeight = 1,
): TierForm {
  return {
    studied,
    unseen: 0,
    stabilityDays,
    difficulty: 5,
    importanceWeight,
    recallTarget,
  };
}

export function defaultForm(): SimulatorForm {
  const today = localTodayISO();
  return {
    scenarioId: "revision-simulator",
    subjectId: "00000000-0000-0000-0000-000000000001",
    startDay: today,
    examDay: addDays(today, 30),
    timeZone: "UTC",
    dayStartHour: 4,
    dailyAttemptCap: 500,
    offDays: [],
    dayCaps: {},
    tiers: [tier(300, "0.95", 120, 2), tier(600, "0.85"), tier(300, "")],
    presetId: "00000000-0000-0000-0000-00000000005a",
    parameters:
      "0.212,1.2931,2.3065,8.2956,6.4133,0.8334,3.0194,0.001,1.8722,0.1666," +
      "0.796,1.4835,0.0614,0.2629,1.6483,0.6014,1.8729,0.5425,0.0912,0.0658,0.1542",
    desiredRetention: 0.9,
    learningSteps: "60,600",
    relearningSteps: "600",
    maximumInterval: 36500,
    enableFuzzing: false,
    mode: "protect_ab_maximize_c",
    pattern: "both",
    missedFraction: 0,
    missedDays: 0,
    minimumJointSuccess: 1,
    attemptSeconds: 12,
    searchRollouts: 2,
    validationRollouts: 8,
    seed: 193,
    timingSearch: "soo",
    newCardMode: "none",
    newCardsPerDay: 0,
    regularNewPerDay: 0,
    allowedNewTiers: [],
    additionalNewTiers: [],
    maximizeNewStarts: false,
    newMinimumRecalls: [0, 0, 0],
    coverageMinimumRecalls: [0, 0, 0],
    fixedProtectionQuota: "",
    reassessVitalRelearning: false,
    vitalRelearningAfter: 3,
    reassessHighYieldRelearning: false,
    highYieldRelearningAfter: 1,
    strategies: [...STRATEGY_IDS],
    cardSamplePerTier: 20,
    reverse: {
      goal: "workload",
      dailyCaps: "100,200,400",
      daysBeforeExam: "2,4,6",
      newCaps: "0,25,50",
      preRevision: "no_study",
      missedDates: "",
    },
    workers: DEFAULT_WORKERS,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function numberAt(
  source: Record<string, unknown> | null,
  key: string,
  fallback: number,
): number {
  const value = source?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringAt(
  source: Record<string, unknown> | null,
  key: string,
  fallback: string,
): string {
  const value = source?.[key];
  return typeof value === "string" && value !== "" ? value : fallback;
}

function boolAt(
  source: Record<string, unknown> | null,
  key: string,
  fallback: boolean,
): boolean {
  const value = source?.[key];
  return typeof value === "boolean" ? value : fallback;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function numberList(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is number =>
          typeof item === "number" && Number.isFinite(item),
      )
    : [];
}

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function tierFrom(value: unknown, fallback: TierForm): TierForm {
  const source = record(value);
  if (!source) {
    return fallback;
  }
  const target = source.recall_target;
  return {
    studied: numberAt(source, "studied", fallback.studied),
    unseen: numberAt(source, "unseen", fallback.unseen),
    stabilityDays: numberAt(source, "stability_days", fallback.stabilityDays),
    difficulty: numberAt(source, "difficulty", fallback.difficulty),
    importanceWeight: numberAt(
      source,
      "importance_weight",
      fallback.importanceWeight,
    ),
    recallTarget:
      typeof target === "number" ? String(target) : target === null ? "" : fallback.recallTarget,
  };
}

function twoGoals(value: unknown): [number, number, number] {
  const values = numberList(value);
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
}

/** Build the editable form from the backend's profile-derived default request. */
export function formFromDefaults(
  defaults: RevisionSimulationDefaultsOut,
): SimulatorForm {
  const form = defaultForm();
  const request = record(defaults.request);
  if (!request) {
    return form;
  }
  const scenario = record(request.scenario);
  const collection = record(request.collection);
  const preset = record(collection?.preset);
  const options = record(request.options);
  const policy = record(scenario?.new_card_policy);
  const timeZone = stringAt(scenario, "time_zone", form.timeZone);
  const dayStartHour = Math.round(
    numberAt(scenario, "day_start_hour", form.dayStartHour),
  );
  const startInstant = stringAt(scenario, "plan_start_at", "");
  const examInstant = stringAt(scenario, "exam_at", "");
  const startDay =
    startInstant === ""
      ? form.startDay
      : zonedDateOf(startInstant, timeZone);
  const examDay =
    examInstant === "" ? form.examDay : zonedDateOf(examInstant, timeZone);
  const tiers = Array.isArray(collection?.tiers) ? collection.tiers : [];
  const offDays = stringList(scenario?.blackout_dates);
  const caps = record(scenario?.daily_attempt_caps);
  const dayCaps: Record<string, string> = {};
  if (caps) {
    for (const [day, value] of Object.entries(caps)) {
      if (typeof value === "number") {
        dayCaps[day] = String(value);
      }
    }
  }
  const strategies = stringList(request.strategies).filter((value) =>
    (STRATEGY_IDS as readonly string[]).includes(value),
  );
  const parameters = numberList(preset?.parameters);
  return {
    ...form,
    scenarioId: stringAt(scenario, "scenario_id", form.scenarioId),
    subjectId: stringAt(collection, "subject_id", form.subjectId),
    startDay,
    examDay,
    timeZone,
    dayStartHour,
    dailyAttemptCap: Math.round(
      numberAt(scenario, "daily_attempt_cap", form.dailyAttemptCap),
    ),
    offDays,
    dayCaps,
    tiers: [
      tierFrom(tiers[0], form.tiers[0]),
      tierFrom(tiers[1], form.tiers[1]),
      tierFrom(tiers[2], form.tiers[2]),
    ],
    presetId: stringAt(preset, "preset_id", form.presetId),
    parameters:
      parameters.length === 21 ? parameters.join(",") : form.parameters,
    desiredRetention: numberAt(
      preset,
      "desired_retention",
      form.desiredRetention,
    ),
    learningSteps: numberList(preset?.learning_steps_seconds).join(",") || form.learningSteps,
    relearningSteps:
      numberList(preset?.relearning_steps_seconds).join(",") || form.relearningSteps,
    maximumInterval: Math.round(
      numberAt(preset, "maximum_interval_days", form.maximumInterval),
    ),
    enableFuzzing: boolAt(preset, "enable_fuzzing", form.enableFuzzing),
    mode: pick(options?.mode, ["protect_a", "protect_ab", "protect_ab_maximize_c"], form.mode),
    pattern: pick(options?.pattern, ["none", "scattered", "final", "both"], form.pattern),
    missedFraction: numberAt(options, "missed_fraction", form.missedFraction),
    missedDays: Math.round(numberAt(options, "missed_days", form.missedDays)),
    minimumJointSuccess: numberAt(
      options,
      "minimum_joint_success",
      form.minimumJointSuccess,
    ),
    attemptSeconds: Math.round(
      numberAt(options, "attempt_seconds", form.attemptSeconds),
    ),
    searchRollouts: Math.round(
      numberAt(options, "search_rollouts", form.searchRollouts),
    ),
    validationRollouts: Math.round(
      numberAt(options, "validation_rollouts", form.validationRollouts),
    ),
    seed: Math.round(numberAt(options, "seed", form.seed)),
    timingSearch: pick(options?.timing_search, ["soo", "full_scan"], form.timingSearch),
    newCardMode: policy?.mode === "capped" ? "capped" : "none",
    newCardsPerDay: Math.round(
      numberAt(policy, "maximum_per_day", form.newCardsPerDay),
    ),
    regularNewPerDay: Math.round(
      numberAt(options, "regular_new_per_day", form.regularNewPerDay),
    ),
    allowedNewTiers: numberList(options?.allowed_new_tiers).map((value) =>
      Math.round(value),
    ),
    additionalNewTiers: numberList(options?.additional_new_tiers).map((value) =>
      Math.round(value),
    ),
    maximizeNewStarts: boolAt(
      options,
      "maximize_new_starts",
      form.maximizeNewStarts,
    ),
    newMinimumRecalls: twoGoals(options?.new_minimum_recalls),
    coverageMinimumRecalls: twoGoals(options?.coverage_minimum_recalls),
    fixedProtectionQuota:
      typeof options?.fixed_protection_quota === "number"
        ? String(options.fixed_protection_quota)
        : "",
    reassessVitalRelearning: boolAt(
      options,
      "reassess_vital_relearning",
      form.reassessVitalRelearning,
    ),
    vitalRelearningAfter: Math.round(
      numberAt(options, "vital_relearning_after", form.vitalRelearningAfter),
    ),
    reassessHighYieldRelearning: boolAt(
      options,
      "reassess_high_yield_relearning",
      form.reassessHighYieldRelearning,
    ),
    highYieldRelearningAfter: Math.round(
      numberAt(
        options,
        "high_yield_relearning_after",
        form.highYieldRelearningAfter,
      ),
    ),
    strategies: strategies.length > 0 ? strategies : form.strategies,
    cardSamplePerTier: Math.round(
      numberAt(request, "card_sample_per_tier", form.cardSamplePerTier),
    ),
    workers: WORKER_CHOICES.includes(defaults.default_workers as SimulatorWorkers)
      ? (defaults.default_workers as SimulatorWorkers)
      : form.workers,
  };
}

function parseNumberList(
  text: string,
  label: string,
  errors: string[],
): number[] {
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const values: number[] = [];
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      errors.push(`${label} must be a comma-separated list of numbers.`);
      return [];
    }
    values.push(value);
  }
  return values;
}

function parseIntegers(
  text: string,
  label: string,
  errors: string[],
): number[] {
  const values = parseNumberList(text, label, errors);
  if (values.some((value) => !Number.isInteger(value) || value < 0)) {
    errors.push(`${label} must contain non-negative whole numbers.`);
    return [];
  }
  return values;
}

/** Convert an ISO date and wall-clock hour in an IANA zone to an ISO instant. */
export function zonedInstant(
  isoDate: string,
  hour: number,
  timeZone: string,
): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const guess = Date.UTC(year, month - 1, day, hour, 0, 0);
  const first = guess - zoneOffsetMs(new Date(guess), timeZone);
  const second = guess - zoneOffsetMs(new Date(first), timeZone);
  return new Date(second).toISOString();
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const values = new Map<string, number>();
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== "literal") {
      values.set(part.type, Number(part.value));
    }
  }
  return (
    Date.UTC(
      values.get("year") ?? 1970,
      (values.get("month") ?? 1) - 1,
      values.get("day") ?? 1,
      values.get("hour") ?? 0,
      values.get("minute") ?? 0,
      values.get("second") ?? 0,
    ) - instant.getTime()
  );
}

/** The calendar date of an instant in an IANA zone. */
export function zonedDateOf(instant: string, timeZone: string): string {
  const date = new Date(instant);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const values = new Map<string, string>();
  for (const part of formatter.formatToParts(date)) {
    values.set(part.type, part.value);
  }
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

export interface BuiltRequest {
  errors: string[];
  request: Record<string, unknown>;
}

/** Build the wire request for the selected tab. */
export function buildRequest(
  form: SimulatorForm,
  tab: SimulatorTab,
): BuiltRequest {
  const errors: string[] = [];
  if (form.startDay >= form.examDay) {
    errors.push("The exam day must be after the revision start day.");
  } else if (daysBetween(form.startDay, form.examDay) > MAX_WINDOW_DAYS) {
    errors.push(`The revision window can span at most ${MAX_WINDOW_DAYS} days.`);
  }
  const parameters = parseNumberList(form.parameters, "FSRS parameters", errors);
  if (parameters.length !== 21) {
    errors.push("FSRS-6 requires exactly 21 parameters.");
  }
  const learningSteps = parseIntegers(
    form.learningSteps,
    "Learning steps",
    errors,
  );
  const relearningSteps = parseIntegers(
    form.relearningSteps,
    "Relearning steps",
    errors,
  );
  const total = form.tiers.reduce(
    (sum, value) => sum + value.studied + value.unseen,
    0,
  );
  if (total > MAX_COLLECTION_SIZE) {
    errors.push(`The collection can contain at most ${MAX_COLLECTION_SIZE} cards.`);
  }
  form.tiers.forEach((value, index) => {
    if (value.studied < 0 || value.unseen < 0) {
      errors.push(`Tier ${index + 1} counts must be non-negative.`);
    }
  });
  if (form.tiers[0].studied < 1) {
    errors.push("Tier A must contain studied cards.");
  }
  if (form.mode !== "protect_a" && form.tiers[1].studied < 1) {
    errors.push("Tier B must contain studied cards for this protection mode.");
  }
  if (form.mode !== "protect_a" && form.tiers[1].recallTarget.trim() === "") {
    errors.push("Tier B needs a recall target for this protection mode.");
  }
  if (form.tiers[0].recallTarget.trim() === "") {
    errors.push("Tier A needs a recall target.");
  }
  if (form.tiers[2].recallTarget.trim() !== "") {
    if (form.tiers[2].studied < 1) {
      errors.push("Protecting Tier C requires studied cards.");
    }
  }
  if (form.mode === "protect_ab" && form.additionalNewTiers.length > 0) {
    errors.push("Minimum-work mode does not allocate discretionary new starts.");
  }
  if (
    form.newCardMode === "capped" &&
    form.newCardsPerDay < 0
  ) {
    errors.push("New cards per day must be non-negative.");
  }
  const strategies =
    tab === "forward"
      ? form.strategies.filter((value) =>
          (STRATEGY_IDS as readonly string[]).includes(value),
        )
      : [];
  if (tab === "forward" && strategies.length === 0) {
    errors.push("Select at least one strategy.");
  }
  if (
    tab === "forward" &&
    form.cardSamplePerTier > 0 &&
    !(strategies.includes("REGULAR_FSRS") && strategies.includes("FULLY_OPTIMIZED"))
  ) {
    errors.push(
      "Card comparison requires the Regular FSRS and Fully optimized strategies.",
    );
  }
  const dailyCaps: Record<string, number> = {};
  for (const [day, text] of Object.entries(form.dayCaps)) {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value) || value < 0) {
      errors.push(`Daily cap for ${day} must be a non-negative number.`);
      continue;
    }
    dailyCaps[day] = Math.round(value);
  }
  const quota =
    form.fixedProtectionQuota.trim() === ""
      ? null
      : Number(form.fixedProtectionQuota);
  if (quota !== null && (!Number.isFinite(quota) || quota < 0 || quota > 1)) {
    errors.push("A fixed protection quota must be between 0 and 1.");
  }
  const reverse = {
    goal: form.reverse.goal,
    daily_caps: parseIntegers(form.reverse.dailyCaps, "Reverse daily caps", errors),
    days_before_exam: parseIntegers(
      form.reverse.daysBeforeExam,
      "Reverse days before the exam",
      errors,
    ),
    new_caps: parseIntegers(form.reverse.newCaps, "Reverse new-card caps", errors),
    pre_revision: form.reverse.preRevision,
    as_of: null,
    missed_dates: form.reverse.missedDates
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value !== ""),
  };
  if (tab === "backward") {
    if (reverse.daily_caps.length === 0) {
      errors.push("Add at least one reverse daily cap.");
    }
    if (reverse.goal === "start" || reverse.goal === "frontier") {
      if (
        reverse.days_before_exam.length === 0 ||
        reverse.days_before_exam.some((value) => value < 1 || value > MAX_WINDOW_DAYS)
      ) {
        errors.push(`Days before the exam must be between 1 and ${MAX_WINDOW_DAYS}.`);
      }
    }
    if (reverse.goal === "intake" && form.allowedNewTiers.length === 0) {
      errors.push("Enable new starts for at least one tier before searching intake.");
    }
  }
  const offDays = new Set(form.offDays);
  const hasDailyCaps = Object.keys(dailyCaps).length > 0;
  if (hasDailyCaps && errors.length === 0) {
    const testsStartDates =
      tab === "backward" && (reverse.goal === "start" || reverse.goal === "frontier");
    const earliestCandidate = testsStartDates
      ? addDays(form.examDay, -Math.max(...reverse.days_before_exam))
      : form.startDay;
    const calendarStart = earliestCandidate < form.startDay ? earliestCandidate : form.startDay;
    for (const day of windowDates(calendarStart, form.examDay)) {
      if (!offDays.has(day)) dailyCaps[day] ??= form.dailyAttemptCap;
    }
  }
  const request: Record<string, unknown> = {
    schema_version: "0.1.0",
    scenario: {
      schema_version: "0.1.0",
      scenario_id: form.scenarioId.trim() || "revision-simulator",
      exam_at: zonedInstant(form.examDay, form.dayStartHour, form.timeZone),
      plan_start_at: zonedInstant(
        form.startDay,
        form.dayStartHour,
        form.timeZone,
      ),
      time_zone: form.timeZone,
      day_start_hour: form.dayStartHour,
      allowed_study_dates: null,
      blackout_dates: [...offDays],
      daily_attempt_cap: hasDailyCaps ? null : form.dailyAttemptCap,
      daily_attempt_caps: hasDailyCaps ? dailyCaps : null,
      total_attempt_cap: null,
      daily_time_cap_seconds: null,
      total_time_cap_seconds: null,
      scope: {},
      new_card_policy: {
        mode: form.newCardMode,
        maximum_per_day: form.newCardsPerDay,
      },
      baseline: "no_extra_reviews",
    },
    collection: {
      tiers: form.tiers.map((value) => ({
        studied: Math.round(value.studied),
        unseen: Math.round(value.unseen),
        stability_days: value.stabilityDays,
        difficulty: value.difficulty,
        importance_weight: value.importanceWeight,
        recall_target:
          value.recallTarget.trim() === "" ? null : Number(value.recallTarget),
        new_recall_goal: 0,
        coverage_goal: 0,
        allow_extra_new: false,
      })),
      preset: {
        preset_id: form.presetId,
        parameters,
        desired_retention: form.desiredRetention,
        learning_steps_seconds: learningSteps,
        relearning_steps_seconds: relearningSteps,
        maximum_interval_days: Math.round(form.maximumInterval),
        enable_fuzzing: form.enableFuzzing,
        version: 0,
      },
      subject_id: form.subjectId.trim() || "00000000-0000-0000-0000-000000000001",
      deck_ids: ["mock-deck-a", "mock-deck-b"],
      deck_weights: [5, 5],
    },
    options: {
      mode: form.mode,
      missed_fraction: form.missedFraction,
      missed_days: form.missedDays > 0 ? Math.round(form.missedDays) : null,
      pattern: form.pattern,
      minimum_joint_success: form.minimumJointSuccess,
      attempt_seconds: Math.round(form.attemptSeconds),
      search_rollouts: Math.round(form.searchRollouts),
      validation_rollouts: Math.round(form.validationRollouts),
      seed: Math.round(form.seed),
      additional_new_tiers: form.additionalNewTiers,
      regular_new_per_day: Math.round(form.regularNewPerDay),
      new_minimum_recalls: form.newMinimumRecalls,
      coverage_minimum_recalls: form.coverageMinimumRecalls,
      maximize_new_starts: form.maximizeNewStarts,
      allowed_new_tiers:
        form.allowedNewTiers.length > 0 ? form.allowedNewTiers : null,
      fixed_protection_quota: quota,
      reassess_vital_relearning: form.reassessVitalRelearning,
      vital_relearning_after: Math.round(form.vitalRelearningAfter),
      reassess_high_yield_relearning: form.reassessHighYieldRelearning,
      high_yield_relearning_after: Math.round(form.highYieldRelearningAfter),
      timing_search: form.timingSearch,
    },
    strategies,
    reverse: tab === "backward" ? reverse : null,
    recall_at: null,
    card_sample_per_tier: tab === "forward" ? Math.round(form.cardSamplePerTier) : 0,
  };
  return { errors, request };
}

function windowDates(startDay: string, examDay: string): string[] {
  const days: string[] = [];
  for (let day = startDay; day < examDay; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

/* ------------------------------------------------------------------ */
/* Result helpers                                                      */
/* ------------------------------------------------------------------ */

export interface ForecastTier {
  existing: {
    cards: number;
    expected_recalls: number;
    target_cards: number | null;
    shortfall_cards: number | null;
    status: string;
  };
  new: {
    cards: number;
    expected_recalls: number;
    target_cards: number | null;
    status: string;
  };
  untouched_cards: number;
}

export interface Forecast {
  pattern: string;
  extra_misses: number;
  rollouts: number;
  recalls: number[];
  attempts: number;
  joint_success: number;
  shortfalls: number[];
  tiers: ForecastTier[];
}

export interface PolicyView {
  protection_start: number;
  reserve_fraction: number;
  workload_fraction: number;
  b_protection_start: number | null;
}

export interface Alternative {
  policy: PolicyView;
  forecasts: Forecast[];
  passed_validation: boolean;
}

export interface StrategyResult {
  policy: string;
  alternative: Alternative;
}

export interface TimelinePoint {
  at: string;
  recall: number;
}

export interface TimelineAttempt {
  at: string;
  rating: string;
  state: string;
  before: number;
  after: number;
}

export interface CardTrace {
  recall: number;
  attempts: number;
  days_since_review: number;
  timeline: {
    points: Array<[string, number]>;
    attempts: TimelineAttempt[];
  };
}

export interface CardResult {
  card_id: string;
  tier: number;
  starting_recall: number;
  stability_days: number;
  difficulty: number;
  original_due: string;
  strategies: Array<{ policy: string; trace: CardTrace }>;
}

export interface CardComparison {
  sample_seed: number;
  cards: CardResult[];
  tiers: Array<{
    summaries: Array<{
      policy: string;
      cards: number;
      expected_recalls: number;
      attempts: number;
    }>;
  }>;
}

export interface ReversePoint {
  value: number;
  usable_days: number;
  calendar_days_before_exam: number;
  daily_cap: number;
  unavailable_reason: string | null;
  passed: boolean;
  expected_attempts_per_day: number;
  expected_new_starts: number;
}

export interface ReverseResult {
  goal: string;
  search: {
    requested: number[];
    points: ReversePoint[];
    best: number | number[] | null;
    status: string | null;
    pre_revision: string;
  } | null;
}

export interface SimulationResult {
  schema_version: string;
  run_id: string;
  scenario_id: string;
  snapshot_fingerprint: string;
  source_fingerprint: string;
  engine_id: string;
  engine_version: string;
  memory_model_id: string;
  memory_model_version: string;
  grade_model_id: string;
  grade_model_version: string;
  seed: number;
  study_days: string[];
  strategies: StrategyResult[];
  starting_recall: RecallProjection;
  no_study_projection: RecallProjection;
  plan: PlanSummary | null;
  reverse: ReverseResult | null;
  card_comparison: CardComparison | null;
  warnings: string[];
}

export interface RecallProjection {
  at: string;
  expected_recalls: number[];
  reviewed_cards: number[];
  scheduling_target: number | null;
}

export interface PlanSummary {
  adaptive: Alternative;
  day_one: Alternative;
  eligible_days: string[];
  initial_miss_allowance: number;
  remaining_miss_allowance: number;
  tier_sizes: number[];
  candidates_evaluated: number;
  memory_version: string;
}

export function asSimulationResult(value: unknown): SimulationResult | null {
  const source = record(value);
  if (!source || typeof source.run_id !== "string") {
    return null;
  }
  return value as SimulationResult;
}

export function strategyLabel(policy: string): string {
  switch (policy) {
    case "NO_REVIEWS":
      return "No reviews";
    case "REGULAR_FSRS":
      return "Regular FSRS";
    case "FSRS_PLUS_OPTIMIZED":
      return "FSRS plus optimized";
    case "FULLY_OPTIMIZED":
      return "Fully optimized";
    default:
      return policy;
  }
}

export function forecastOf(alternative: Alternative | null | undefined): Forecast | null {
  if (!alternative) {
    return null;
  }
  return (
    alternative.forecasts.find(
      (forecast) => forecast.pattern === "full" && forecast.extra_misses === 0,
    ) ??
    alternative.forecasts[0] ??
    null
  );
}

export function formatPercent(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${Math.round(value * 100)}%`
    : "—";
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(digits)
    : "—";
}

export function settingsExport(form: SimulatorForm): string {
  return JSON.stringify(
    { kind: "revision-simulator-settings", version: 1, form },
    null,
    2,
  );
}

export function parseSettingsImport(text: string): SimulatorForm | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    const source = record(parsed);
    if (!source || source.kind !== "revision-simulator-settings") {
      return null;
    }
    const form = record(source.form);
    if (!form) {
      return null;
    }
    return { ...defaultForm(), ...(form as unknown as Partial<SimulatorForm>) };
  } catch {
    return null;
  }
}

export function resultExport(result: SimulationResult): string {
  return JSON.stringify(
    { kind: "revision-simulator-result", version: 1, result },
    null,
    2,
  );
}

export function parseResultImport(text: string): SimulationResult | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    const source = record(parsed);
    if (!source || source.kind !== "revision-simulator-result") {
      return null;
    }
    return asSimulationResult(source.result);
  } catch {
    return null;
  }
}
