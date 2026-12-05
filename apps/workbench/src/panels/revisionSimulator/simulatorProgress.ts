import type { RevisionSimulationJobOut } from "@fsrs-cards/api-client";

import {
  advanceMonotonic,
  assessStall,
  buildCompletion,
  countLabel,
  estimateThroughput,
  formatCount,
  formatEta,
  mergeSample,
  resolveSegmentSizes,
  type ProgressSample,
  type ProgressTone,
  type StageBar,
  type StageProgressView,
  type StageSegment,
} from "../../shell/progress/stageProgress";

export interface SimulatorProgressInput {
  job: RevisionSimulationJobOut;
  now: number;
  startedAt: number | null;
  endedAt: number | null;
  samples: readonly ProgressSample[];
  lastActivityAt: number | null;
  cancelling: boolean;
}

function statusTone(job: RevisionSimulationJobOut): ProgressTone {
  if (job.status === "succeeded") {
    return "success";
  }
  if (job.status === "failed") {
    return "danger";
  }
  if (job.status === "cancelled") {
    return "warning";
  }
  return "active";
}

function segmentTone(
  state: "pending" | "active" | "done" | "error" | "cancelled",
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

function unitNoun(unit: string | null | undefined): string {
  return unit && unit.length > 0 ? unit : "work units";
}

function prepareStage(job: RevisionSimulationJobOut): StageBar {
  return {
    id: "prepare",
    label: "Preparing",
    detail: job.phase,
    unit: "stages",
    completed: 0,
    total: null,
    fraction: null,
    tone: statusTone(job),
    countText: "Preparing",
    ticker: job.message === job.phase ? null : job.message,
    rateText: null,
    etaText: null,
    stalled: false,
    stalledText: null,
  };
}

export function buildSimulatorProgressView({
  job,
  now,
  startedAt,
  endedAt,
  samples,
  lastActivityAt,
}: SimulatorProgressInput): StageProgressView {
  const segments: StageSegment[] = (job.stages ?? []).map((stage) => ({
    id: stage.id,
    label: stage.label,
    state: stage.state,
    weight: stage.weight ?? null,
    fraction: stage.progress ?? null,
    tone: segmentTone(stage.state),
  }));
  const sized = resolveSegmentSizes(segments);
  const completedStages =
    job.overall?.completed_stages ??
    segments.filter((segment) => segment.state === "done").length;
  const totalStages = job.overall?.total_stages ?? segments.length;
  const preparing =
    job.stage === null ||
    job.stage === undefined ||
    job.stage.id === "prepare" ||
    job.stage.index === 0;

  const overall =
    sized.length > 1
      ? {
          label: "Simulation strategy progress",
          segments: sized,
          summary:
            preparing && job.status === "running"
              ? `Preparing · 0 of ${totalStages} strategies`
              : `${completedStages} of ${totalStages} strategies`,
          tone: statusTone(job),
        }
      : null;

  const current = job.stage;
  let stage: StageBar | null = null;
  if (
    current === null ||
    current === undefined ||
    previousStageIsPlaceholder(current)
  ) {
    stage = preparing ? prepareStage(job) : null;
  } else {
    const total = current.total > 0 ? current.total : null;
    const monotonic = advanceMonotonic(null, {
      stageId: current.id ?? job.phase,
      completed: current.completed,
      total,
      fraction: current.progress ?? null,
    });
    const rate = estimateThroughput(
      samples,
      now,
      total,
      monotonic.completed,
    );
    const stall = assessStall(
      lastActivityAt,
      now,
      job.status === "running",
    );
    const unit = unitNoun(current.unit);
    const countText =
      total === null
        ? `${formatCount(monotonic.completed)} ${unit}`
        : countLabel(monotonic.completed, total, unit);
    const tickerParts: string[] = [];
    if (job.message && job.message !== current.detail) {
      tickerParts.push(job.message);
    }
    if (current.current_total > 0) {
      tickerParts.push(
        `${formatCount(current.current_done)} / ${formatCount(current.current_total)}`,
      );
    }
    stage = {
      id: current.id ?? job.phase,
      label: current.label ?? job.phase,
      detail:
        current.detail && current.detail !== current.label
          ? current.detail
          : null,
      unit,
      completed: monotonic.completed,
      total,
      fraction: monotonic.fraction,
      tone: statusTone(job),
      countText,
      ticker: tickerParts.length > 0 ? tickerParts.join(" · ") : null,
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
  }

  const elapsedMs =
    startedAt !== null && endedAt !== null ? endedAt - startedAt : null;
  const completion =
    job.status === "succeeded"
      ? buildCompletion({
          kind: "simulation",
          outcome: "succeeded",
          strategies: totalStages,
          elapsedMs,
        })
      : job.status === "failed"
        ? buildCompletion({
            kind: "simulation",
            outcome: "failed",
            message: job.error?.message ?? "The simulation failed.",
          })
        : job.status === "cancelled"
          ? buildCompletion({
              kind: "simulation",
              outcome: "cancelled",
              strategies: totalStages,
              elapsedMs,
            })
          : null;

  const liveMessage = completion
    ? `${completion.title}. ${completion.detail}`.trim()
    : stage !== null
      ? `${stage.label}: ${stage.countText}${
          stage.etaText ? `, ${stage.etaText}` : ""
        }`
      : job.phase;

  return { overall, stage, completion, liveMessage };
}

function previousStageIsPlaceholder(
  stage: NonNullable<RevisionSimulationJobOut["stage"]>,
): boolean {
  return stage.id === "prepare" || stage.index === 0;
}

export function simulatorSamples(
  previous: readonly ProgressSample[],
  job: RevisionSimulationJobOut,
  now: number,
): ProgressSample[] {
  const stage = job.stage;
  if (stage === null || stage === undefined || stage.total <= 0) {
    return previous.slice();
  }
  return mergeSample(previous, {
    at: now,
    processed: stage.completed,
    stage: stage.id ?? job.phase,
  });
}
