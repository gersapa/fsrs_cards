/**
 * Pure staged-progress model shared by the Revision Simulator and transfer panels.
 *
 * The overall bar reports position across stages/segments; it never fabricates a
 * global percentage across incomparable units. The stage bar owns the detailed
 * count and denominator for the current stage.
 */

export type StageState = "pending" | "active" | "done" | "error" | "cancelled";

export type ProgressTone =
  | "active"
  | "success"
  | "warning"
  | "danger"
  | "muted";

export interface ProgressSample {
  at: number;
  processed: number;
  /** Samples are reset when the stage id changes. */
  stage?: string;
}

export interface StageSegment {
  id: string;
  label: string;
  state: StageState;
  /** Relative planned work. Used only when every segment has a positive weight. */
  weight?: number | null;
  /** 0..1 fill inside the segment; null for pending/indeterminate. */
  fraction?: number | null;
  tone?: ProgressTone;
}

export interface SizedStageSegment extends StageSegment {
  flexGrow: number;
}

export interface OverallBar {
  /** Distinct accessible name, e.g. "Overall import progress". */
  label: string;
  segments: SizedStageSegment[];
  /** Human summary, e.g. "2 of 4 strategies" or "342 of 1,200 records". */
  summary: string;
  tone: ProgressTone;
}

export interface StageBar {
  id: string;
  /** Distinct accessible name, e.g. "Current import stage". */
  label: string;
  detail: string | null;
  unit: string;
  completed: number;
  /** null or <= 0 means indeterminate. */
  total: number | null;
  /** 0..1, or null when indeterminate. */
  fraction: number | null;
  tone: ProgressTone;
  countText: string;
  ticker: string | null;
  rateText: string | null;
  etaText: string | null;
  stalled: boolean;
  stalledText: string | null;
}

export interface CompletionSummary {
  tone: ProgressTone;
  title: string;
  detail: string;
}

export interface StageProgressView {
  /** null when there is only one stage; the stage bar then carries the position. */
  overall: OverallBar | null;
  stage: StageBar | null;
  completion: CompletionSummary | null;
  /** Throttled by throttleLiveMessage before it reaches the component. */
  liveMessage: string;
}

export interface Throughput {
  perSecond: number;
  remainingSeconds: number | null;
}

export interface MonotonicStage {
  stageId: string;
  completed: number;
  total: number | null;
  fraction: number | null;
}

export type CompletionOutcome = "succeeded" | "failed" | "cancelled";

export interface CompletionInput {
  kind: "import" | "export" | "simulation";
  outcome: CompletionOutcome;
  records?: number | null;
  media?: number | null;
  parts?: number | null;
  strategies?: number | null;
  elapsedMs?: number | null;
  message?: string | null;
}

export interface LiveMessageState {
  text: string;
  at: number;
}

const COUNT_FORMAT = new Intl.NumberFormat("en-US");

export function formatCount(value: number): string {
  return COUNT_FORMAT.format(Math.max(0, Math.round(value)));
}

export function progressFraction(
  completed: number,
  total: number | null,
): number | null {
  if (total === null || total <= 0) {
    return null;
  }
  return Math.min(1, Math.max(0, completed / total));
}

export function progressPercent(completed: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
}

export function countLabel(
  completed: number,
  total: number | null,
  noun: string,
): string {
  const current = formatCount(completed);
  if (total === null || total <= 0) {
    return `${current} ${noun}`;
  }
  return `${current} / ${formatCount(total)} ${noun}`;
}

/**
 * Size segments once per plan. Proportional sizing is used only when every
 * segment has a finite positive weight; otherwise all segments share equally.
 * Weights are normalized to integer basis points so layout does not jitter.
 */
export function resolveSegmentSizes(
  segments: readonly StageSegment[],
): SizedStageSegment[] {
  const weights = segments.map((segment) => segment.weight ?? null);
  const proportional =
    weights.length > 0 &&
    weights.every(
      (weight): weight is number =>
        typeof weight === "number" &&
        Number.isFinite(weight) &&
        weight > 0,
    );

  if (!proportional) {
    return segments.map((segment) => ({ ...segment, flexGrow: 1 }));
  }

  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return segments.map((segment, index) => ({
    ...segment,
    flexGrow: Math.max(1, Math.round(((weights[index] ?? 0) / total) * 10_000)),
  }));
}

/**
 * Keep displayed progress monotonic within a stage. When a total grows, the
 * completed count is preserved and the fraction is recomputed, so the bar never
 * jumps backwards. A stage change starts a fresh sequence.
 */
export function advanceMonotonic(
  previous: MonotonicStage | null,
  next: MonotonicStage,
): MonotonicStage {
  if (previous === null || previous.stageId !== next.stageId) {
    return { ...next, fraction: next.fraction ?? progressFraction(next.completed, next.total) };
  }
  const completed = Math.max(previous.completed, next.completed);
  return {
    stageId: next.stageId,
    completed,
    total: next.total,
    fraction:
      next.total !== null && next.total > 0
        ? progressFraction(completed, next.total)
        : next.fraction,
  };
}

export function mergeSample(
  previous: readonly ProgressSample[],
  sample: ProgressSample,
  maxWindowMs = 6_000,
): ProgressSample[] {
  const last = previous[previous.length - 1];
  if (last !== undefined && last.stage !== sample.stage) {
    return [sample];
  }
  if (last !== undefined && sample.at <= last.at) {
    return previous.slice();
  }
  return [...previous, sample].filter(
    (item) => sample.at - item.at <= maxWindowMs,
  );
}

export function estimateThroughput(
  samples: readonly ProgressSample[],
  now: number,
  total: number | null,
  processed: number,
): Throughput | null {
  const window = samples.filter((sample) => now - sample.at <= 6_000);
  if (window.length < 2) {
    return null;
  }
  const first = window[0];
  const last = window[window.length - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  const elapsed = (last.at - first.at) / 1_000;
  if (elapsed < 2) {
    return null;
  }
  const rate = (last.processed - first.processed) / elapsed;
  if (!Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return {
    perSecond: rate,
    remainingSeconds:
      total !== null && total > processed
        ? Math.round((total - processed) / rate)
        : null,
  };
}

export function formatEta(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) {
    return `~${whole}s`;
  }
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes < 60) {
    return rest === 0 ? `~${minutes}m` : `~${minutes}m ${rest}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes === 0
    ? `~${hours}h`
    : `~${hours}h ${remainingMinutes}m`;
}

export function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1_000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) {
    return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes === 0
    ? `${hours}h`
    : `${hours}h ${remainingMinutes}m`;
}

export interface StallAssessment {
  stalled: boolean;
  silentSeconds: number;
}

/**
 * A stall is a heuristic, not a failure. Callers should disable it where no
 * heartbeat is expected (for example a synthetic upload with no server feed).
 */
export function assessStall(
  lastActivityAt: number | null,
  now: number,
  active: boolean,
  thresholdMs = 15_000,
): StallAssessment {
  if (!active || lastActivityAt === null) {
    return { stalled: false, silentSeconds: 0 };
  }
  const silentMs = Math.max(0, now - lastActivityAt);
  return {
    stalled: silentMs >= thresholdMs,
    silentSeconds: Math.floor(silentMs / 1_000),
  };
}

export function buildCompletion(input: CompletionInput): CompletionSummary {
  const noun =
    input.kind === "simulation"
      ? "Simulation"
      : input.kind === "export"
        ? "Export"
        : "Import";
  const tone: ProgressTone =
    input.outcome === "succeeded"
      ? "success"
      : input.outcome === "cancelled"
        ? "warning"
        : "danger";
  const title =
    input.outcome === "succeeded"
      ? `${noun} complete`
      : input.outcome === "cancelled"
        ? `${noun} cancelled`
        : `${noun} failed`;

  const details: string[] = [];
  if (input.strategies != null) {
    details.push(`${formatCount(input.strategies)} strategies`);
  }
  if (input.records != null) {
    details.push(`${formatCount(input.records)} records`);
  }
  if (input.media != null && input.media > 0) {
    details.push(`${formatCount(input.media)} media`);
  }
  if (input.parts != null && input.parts > 1) {
    details.push(`${formatCount(input.parts)} parts`);
  }
  if (input.elapsedMs != null && input.elapsedMs > 0) {
    details.push(`in ${formatElapsed(input.elapsedMs)}`);
  }
  if (input.outcome !== "succeeded" && input.message) {
    details.push(input.message);
  }

  return { tone, title, detail: details.join(" · ") };
}

/**
 * Announce only changed text, at most once per interval. Returns the state to
 * keep and whether the new text should be announced now.
 */
export function throttleLiveMessage(
  previous: LiveMessageState,
  next: string,
  now: number,
  minIntervalMs = 1_000,
): { state: LiveMessageState; changed: boolean } {
  if (next === previous.text) {
    return { state: previous, changed: false };
  }
  if (now - previous.at < minIntervalMs) {
    return { state: previous, changed: false };
  }
  return { state: { text: next, at: now }, changed: true };
}
