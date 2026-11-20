/**
 * Pure timing and state decisions for background semantic indexing.
 *
 * Kept free of React, timers, storage, and the API client so the policy can be
 * unit-tested deterministically. The controller owns the side effects.
 */

export const IDLE_MS = 60_000;
export const ACTIVITY_TICK_MS = 5_000;
export const AUTO_BATCH = 20;
export const AUTO_GAP_MS = 4_000;
export const AUTO_WINDOW_MS = 300_000;
export const AUTO_WINDOW_NOTES = 500;
export const MANUAL_BATCH = 100;
export const MANUAL_WINDOW_MS = 900_000;
export const MANUAL_WINDOW_NOTES = 2_000;
export const BUILD_THRESHOLD = 1_000;
export const WRITE_THROUGH_DEBOUNCE_MS = 1_500;
export const WRITE_THROUGH_FLUSH = 20;
export const WRITE_THROUGH_CAP = 200;
export const STATUS_POLL_MS = 600_000;
export const SESSION_POLL_MS = 30_000;
export const LEASE_TTL_MS = 30_000;
export const WAKE_REFRESH_MS = 2_000;
export const ERROR_BACKOFF_MS = 300_000;

export interface SemanticIndexCounts {
  available: boolean;
  modelId: string | null;
  indexed: number;
  total: number;
  stale: number;
}

export type SemanticIndexPhase =
  | "unavailable"
  | "idle"
  | "pendingBuild"
  | "running"
  | "paused"
  | "blocked"
  | "error";

export type SemanticIndexMode = "auto" | "manual" | "write-through" | null;

export type PauseReason =
  | "user"
  | "session"
  | "activity"
  | "budget"
  | "hidden"
  | "busy"
  | null;

export interface SemanticIndexState {
  phase: SemanticIndexPhase;
  mode: SemanticIndexMode;
  pauseReason: PauseReason;
  counts: SemanticIndexCounts;
  /** Notes written by the current run, for progress display. */
  processedThisRun: number;
  runStartedAt: number | null;
  error: string | null;
  dialogOpen: boolean;
}

export type BuildReason = "model" | "backlog" | null;

export interface AutoDecisionInput {
  now: number;
  lastActivityAt: number;
  sharedActivityAt: number;
  idleMs: number;
  autoEnabled: boolean;
  available: boolean;
  sessionActive: boolean;
  stale: number;
  buildReason: BuildReason;
  running: boolean;
  budgetExhausted: boolean;
}

export type AutoDecision =
  | "disabled"
  | "unavailable"
  | "pending-build"
  | "blocked-session"
  | "wait-activity"
  | "wait-budget"
  | "up-to-date"
  | "running"
  | "start";

export const EMPTY_COUNTS: SemanticIndexCounts = {
  available: false,
  modelId: null,
  indexed: 0,
  total: 0,
  stale: 0,
};

export const IDLE_STATE: SemanticIndexState = {
  phase: "unavailable",
  mode: null,
  pauseReason: null,
  counts: EMPTY_COUNTS,
  processedThisRun: 0,
  runStartedAt: null,
  error: null,
  dialogOpen: false,
};

export function estimateBuildMinutes(stale: number): number {
  if (stale <= 0) {
    return 0;
  }
  // Conservative: roughly 600 notes per minute for a manual build, rounded up.
  return Math.max(1, Math.ceil(stale / 600));
}

export function buildReason(
  counts: SemanticIndexCounts,
  lastIndexedModelId: string | null,
): BuildReason {
  if (
    counts.available &&
    counts.modelId !== null &&
    lastIndexedModelId !== null &&
    counts.modelId !== lastIndexedModelId
  ) {
    return "model";
  }
  if (counts.available && counts.stale >= BUILD_THRESHOLD) {
    return "backlog";
  }
  return null;
}

export function effectiveLastActivity(
  localActivityAt: number,
  sharedActivityAt: number,
): number {
  return Math.max(localActivityAt, sharedActivityAt);
}

export function decideAutoAction(input: AutoDecisionInput): AutoDecision {
  if (!input.autoEnabled) {
    return "disabled";
  }
  if (!input.available) {
    return "unavailable";
  }
  if (input.running) {
    return "running";
  }
  if (input.buildReason !== null) {
    return "pending-build";
  }
  if (input.sessionActive) {
    return "blocked-session";
  }
  if (input.stale === 0) {
    return "up-to-date";
  }
  if (input.budgetExhausted) {
    return "wait-budget";
  }
  const lastActivity = effectiveLastActivity(
    input.lastActivityAt,
    input.sharedActivityAt,
  );
  if (input.now - lastActivity < input.idleMs) {
    return "wait-activity";
  }
  return "start";
}

export interface ChipModel {
  label: string;
  tone: "normal" | "warn" | "error";
}

export function chipFor(
  state: SemanticIndexState,
  autoEnabled: boolean,
): ChipModel | null {
  if (state.phase === "unavailable") {
    return null;
  }
  if (state.phase === "error") {
    return { label: "Semantic index failed", tone: "error" };
  }
  if (state.phase === "pendingBuild") {
    return { label: `${state.counts.stale} notes need indexing`, tone: "warn" };
  }
  if (state.phase === "blocked") {
    return { label: "Indexing in another window", tone: "normal" };
  }
  if (state.phase === "running") {
    const progress =
      state.counts.total > 0
        ? `${state.counts.indexed}/${state.counts.total}`
        : String(state.processedThisRun);
    return { label: `Indexing ${progress}`, tone: "normal" };
  }
  if (state.phase === "paused") {
    if (state.pauseReason === "session") {
      return { label: "Index paused for review", tone: "normal" };
    }
    if (state.pauseReason === "budget") {
      return { label: "Index paused", tone: "normal" };
    }
    if (state.pauseReason === "hidden") {
      return { label: "Index paused", tone: "normal" };
    }
    return { label: "Index paused", tone: "normal" };
  }
  if (state.counts.stale > 0 && autoEnabled) {
    return { label: `${state.counts.stale} notes pending`, tone: "normal" };
  }
  return null;
}

export function shouldQueueWriteThrough(
  available: boolean,
  sessionActive: boolean,
): boolean {
  return available && !sessionActive;
}

export function clampWriteThroughQueue(noteIds: Iterable<string>): string[] {
  const unique = Array.from(new Set(noteIds));
  return unique.slice(0, WRITE_THROUGH_CAP);
}
