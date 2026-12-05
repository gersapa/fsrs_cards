import type { FszcProgress } from "@fsrs-cards/api-client";

import {
  assessStall,
  buildCompletion,
  countLabel,
  estimateThroughput,
  formatCount,
  formatEta,
  mergeSample,
  resolveSegmentSizes,
  type ProgressTone,
  type StageBar,
  type StageProgressView,
  type StageSegment,
} from "../../shell/progress/stageProgress";
import type { FszcProgressState, TransferLocalStage } from "./fszcProgress";

export interface TransferStageDef {
  id: string;
  label: string;
  unit: string;
}

export const IMPORT_STAGES: readonly TransferStageDef[] = [
  { id: "upload", label: "Upload", unit: "bytes" },
  { id: "reading", label: "Read", unit: "records" },
  { id: "media", label: "Media", unit: "media" },
  { id: "notes", label: "Records", unit: "records" },
];

export const EXPORT_STAGES: readonly TransferStageDef[] = [
  { id: "reading", label: "Read", unit: "records" },
  { id: "media", label: "Media", unit: "media" },
  { id: "writing", label: "Write", unit: "records" },
  { id: "save", label: "Save", unit: "bytes" },
];

export const SET_IMPORT_STAGES: readonly TransferStageDef[] = [
  { id: "parts", label: "Stage parts", unit: "parts" },
  { id: "reading", label: "Read", unit: "sections" },
  { id: "media", label: "Media", unit: "media" },
  { id: "notes", label: "Records", unit: "records" },
];

export interface TransferViewOptions {
  stages?: readonly TransferStageDef[];
}

/**
 * Fold a polled snapshot into the view state, keeping a short per-stage sample
 * history for ETA and a heartbeat for stall detection.
 */
export function applyProgressSnapshot(
  state: FszcProgressState,
  snapshot: FszcProgress,
  now: number,
): FszcProgressState {
  const key = `${snapshot.phase}|${snapshot.stage ?? ""}|${snapshot.processed}|${snapshot.total}|${snapshot.done}|${snapshot.cancelled}`;
  const changed = state.lastKey !== key;
  const stageId = snapshot.stage ?? snapshot.phase;
  const samples = changed
    ? mergeSample(state.samples ?? [], {
        at: now,
        processed: snapshot.processed,
        stage: stageId,
      })
    : (state.samples ?? []);
  return {
    ...state,
    snapshot,
    samples,
    lastKey: key,
    lastActivityAt: changed ? now : (state.lastActivityAt ?? now),
  };
}

export function withLocalStage(
  state: FszcProgressState,
  localStage: TransferLocalStage,
  now: number,
): FszcProgressState {
  return { ...state, localStage, lastActivityAt: now };
}

function stageTone(
  success: boolean,
  cancelled: boolean,
  failed: boolean,
): ProgressTone {
  if (failed) {
    return "danger";
  }
  if (cancelled) {
    return "warning";
  }
  if (success) {
    return "success";
  }
  return "active";
}

function segmentTone(
  state: StageSegment["state"],
): ProgressTone {
  switch (state) {
    case "done":
      return "success";
    case "error":
      return "danger";
    case "cancelled":
      return "warning";
    case "active":
      return "active";
    default:
      return "muted";
  }
}

export function buildTransferProgressView(
  state: FszcProgressState,
  kind: "import" | "export",
  now: number,
  options: TransferViewOptions = {},
): StageProgressView {
  const stages = options.stages ?? (kind === "import" ? IMPORT_STAGES : EXPORT_STAGES);
  const snapshot = state.snapshot;
  const local = state.localStage ?? null;
  const stageId =
    local?.id ??
    snapshot?.stage ??
    snapshot?.phase ??
    (kind === "import" ? "upload" : "reading");
  const found = stages.findIndex((stage) => stage.id === stageId);
  const index = found >= 0 ? found : 0;
  const current = stages[index] ?? stages[0]!;
  const success = state.failure === null && snapshot?.done === true && !snapshot.cancelled;
  const cancelled =
    state.failure === null &&
    (snapshot?.cancelled === true || snapshot?.phase === "cancelled");
  const failed = state.failure !== null || snapshot?.phase === "failed";
  const terminal = success || cancelled || failed;
  const tone = stageTone(success, cancelled, failed);

  const overallProcessed =
    snapshot?.overall_processed ?? state.baseProcessed ?? 0;
  const recordTotal = state.overallTotal > 0 ? state.overallTotal : null;
  const activeFraction = local
    ? local.total !== null && local.total > 0
      ? local.completed / local.total
      : null
    : current.id === "notes" && recordTotal !== null
      ? overallProcessed / recordTotal
      : snapshot !== null && snapshot.total > 0
        ? snapshot.processed / snapshot.total
        : null;

  const segments: StageSegment[] = stages.map((stage, position) => {
    let segmentState: StageSegment["state"] = "pending";
    if (success) {
      segmentState = "done";
    } else if (position < index) {
      segmentState = "done";
    } else if (position === index) {
      segmentState = failed
        ? "error"
        : cancelled
          ? "cancelled"
          : terminal
            ? "done"
            : "active";
    }
    return {
      id: stage.id,
      label: stage.label,
      state: segmentState,
      weight: null,
      fraction: segmentState === "done" ? 1 : position === index ? activeFraction : null,
      tone: segmentTone(segmentState),
    };
  });

  const summary =
    local !== null &&
    local.id === "parts" &&
    local.total !== null &&
    local.total > 0
      ? `${formatCount(local.completed)} of ${formatCount(local.total)} parts`
      : recordTotal !== null
        ? `${formatCount(success ? recordTotal : overallProcessed)} of ${formatCount(recordTotal)} records`
        : local &&
            local.total !== null &&
            local.total > 0
          ? `${formatCount(local.completed)} of ${formatCount(local.total)} ${local.unit}`
          : `${Math.min(index + 1, stages.length)} of ${stages.length}`;

  const overall =
    stages.length > 1
      ? {
          label:
            kind === "import"
              ? "Overall import progress"
              : "Overall export progress",
          segments: resolveSegmentSizes(segments),
          summary,
          tone,
        }
      : null;

  let stage: StageBar | null;
  if (local !== null) {
    const fraction =
      local.total !== null && local.total > 0
        ? local.completed / local.total
        : null;
    stage = {
      id: local.id,
      label: local.label,
      detail: null,
      unit: local.unit,
      completed: local.completed,
      total: local.total,
      fraction,
      tone,
      countText: countLabel(local.completed, local.total, local.unit),
      ticker: local.ticker ?? null,
      rateText: null,
      etaText: null,
      stalled: false,
      stalledText: null,
    };
  } else if (snapshot !== null) {
    const total = snapshot.total > 0 ? snapshot.total : null;
    const completed =
      current.id === "notes" && recordTotal !== null
        ? overallProcessed
        : snapshot.processed;
    const denominator =
      current.id === "notes" && recordTotal !== null ? recordTotal : total;
    const fraction =
      denominator !== null && denominator > 0
        ? Math.min(1, completed / denominator)
        : null;
    const unit = snapshot.unit ?? current.unit;
    const rate = estimateThroughput(
      state.samples ?? [],
      now,
      denominator,
      completed,
    );
    const stall = assessStall(
      state.lastActivityAt ?? null,
      now,
      !terminal && current.id !== "upload",
    );
    stage = {
      id: current.id,
      label: current.label,
      detail:
        snapshot.phase && snapshot.phase !== current.label
          ? snapshot.phase
          : null,
      unit,
      completed,
      total: denominator,
      fraction,
      tone,
      countText: countLabel(completed, denominator, unit),
      ticker: snapshot.current ?? null,
      rateText:
        rate !== null
          ? `${formatCount(Math.max(1, Math.round(rate.perSecond)))} ${unit}/s`
          : null,
      etaText:
        rate?.remainingSeconds != null
          ? `${formatEta(rate.remainingSeconds)} left`
          : null,
      stalled: stall.stalled,
      stalledText: stall.stalled
        ? `Still working — no progress for ${stall.silentSeconds}s`
        : null,
    };
  } else {
    stage = {
      id: current.id,
      label: kind === "import" ? "Uploading container…" : "Preparing archive…",
      detail: null,
      unit: current.unit,
      completed: 0,
      total: null,
      fraction: null,
      tone,
      countText: "Preparing",
      ticker: null,
      rateText: null,
      etaText: null,
      stalled: false,
      stalledText: null,
    };
  }

  const elapsedMs =
    state.startedAt != null && state.endedAt != null
      ? state.endedAt - state.startedAt
      : null;
  const completion = terminal
    ? buildCompletion({
        kind,
        outcome: failed ? "failed" : cancelled ? "cancelled" : "succeeded",
        records:
          state.summary?.records ?? recordTotal ?? overallProcessed,
        media: state.summary?.media ?? null,
        parts: state.partCount > 1 ? state.partCount : null,
        elapsedMs,
        message:
          state.failure ??
          (failed ? snapshot?.message ?? "The transfer failed." : null),
      })
    : null;

  const liveMessage = completion
    ? `${completion.title}. ${completion.detail}`.trim()
    : stage !== null
      ? `${stage.label}: ${stage.countText}${
          stage.etaText ? `, ${stage.etaText}` : ""
        }`
      : snapshot?.phase ?? "";

  return { overall, stage, completion, liveMessage };
}
