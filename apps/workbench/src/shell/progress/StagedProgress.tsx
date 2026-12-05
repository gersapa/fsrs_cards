import { useRef } from "react";

import type {
  CompletionSummary,
  OverallBar,
  ProgressTone,
  StageBar,
  StageProgressView,
  StageSegment,
  StageState,
} from "./stageProgress";
import {
  throttleLiveMessage,
  type LiveMessageState,
} from "./stageProgress";
import styles from "./StagedProgress.module.css";

export interface StageCancel {
  label: string;
  pendingLabel: string;
  pending: boolean;
  onCancel(): void;
  testId?: string;
}

export interface StageProgressProps {
  view: StageProgressView;
  cancel?: StageCancel | null;
  testId?: string;
  overallTestId?: string;
  stageTestId?: string;
}

const TONE_CLASS: Record<ProgressTone, string | undefined> = {
  active: styles.toneActive,
  success: styles.toneSuccess,
  warning: styles.toneWarning,
  danger: styles.toneDanger,
  muted: styles.toneMuted,
};

const SEGMENT_CLASS: Record<StageState, string | undefined> = {
  pending: styles.segmentPending,
  active: styles.segmentActive,
  done: styles.segmentDone,
  error: styles.segmentError,
  cancelled: styles.segmentCancelled,
};

function segmentWidth(segment: StageSegment): number {
  if (segment.fraction != null) {
    return Math.min(100, Math.max(0, segment.fraction * 100));
  }
  if (segment.state === "done") {
    return 100;
  }
  if (segment.state === "error" || segment.state === "cancelled") {
    return 100;
  }
  if (segment.state === "active") {
    return 35;
  }
  return 0;
}

function OverallProgress({
  overall,
  testId,
}: {
  overall: OverallBar;
  testId: string;
}) {
  const done = overall.segments.filter(
    (segment) => segment.state === "done",
  ).length;
  return (
    <div className={styles.overallBlock}>
      <div className={styles.overallHeader}>
        <span className={styles.overallLabel}>{overall.label}</span>
        <span className={styles.overallSummary}>{overall.summary}</span>
      </div>
      <div
        className={`${styles.overallTrack} ${TONE_CLASS[overall.tone] ?? ""}`}
        role="progressbar"
        aria-label={overall.label}
        aria-valuemin={0}
        aria-valuemax={overall.segments.length}
        aria-valuenow={done}
        aria-valuetext={overall.summary}
        data-testid={testId}
      >
        {overall.segments.map((segment) => {
          const width = segmentWidth(segment);
          return (
            <span
              key={segment.id}
              className={`${styles.segment} ${SEGMENT_CLASS[segment.state] ?? ""}`}
              style={{ flexGrow: segment.flexGrow }}
              data-stage-id={segment.id}
              data-state={segment.state}
              title={segment.label}
              aria-hidden="true"
            >
              {width > 0 ? (
                <span
                  className={`${styles.segmentFill}${
                    segment.state === "active" && segment.fraction == null
                      ? ` ${styles.segmentIndeterminate}`
                      : ""
                  }`}
                  style={{ width: `${width}%` }}
                />
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function StageProgressBar({
  stage,
  testId,
}: {
  stage: StageBar;
  testId: string;
}) {
  const indeterminate = stage.fraction === null;
  const width = indeterminate ? 35 : (stage.fraction ?? 0) * 100;
  const valueText = stage.etaText
    ? `${stage.countText}, ${stage.etaText}`
    : stage.countText;
  return (
    <div
      className={`${styles.stageTrack} ${TONE_CLASS[stage.tone] ?? ""}${
        indeterminate ? ` ${styles.indeterminate}` : ""
      }`}
      role="progressbar"
      aria-label={stage.label}
      aria-valuemin={indeterminate ? undefined : 0}
      aria-valuemax={indeterminate ? undefined : (stage.total ?? 0)}
      aria-valuenow={indeterminate ? undefined : stage.completed}
      aria-valuetext={valueText}
      aria-busy={indeterminate || undefined}
      data-testid={testId}
    >
      <span className={styles.stageFill} style={{ width: `${width}%` }} />
    </div>
  );
}

function Completion({ summary }: { summary: CompletionSummary }) {
  return (
    <div
      className={`${styles.completion} ${TONE_CLASS[summary.tone] ?? ""}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="stage-progress-completion"
    >
      <p className={styles.completionTitle}>{summary.title}</p>
      {summary.detail ? (
        <p className={styles.completionDetail}>{summary.detail}</p>
      ) : null}
    </div>
  );
}

export function StageProgress({
  view,
  cancel,
  testId,
  overallTestId,
  stageTestId,
}: StageProgressProps) {
  const rootTestId = testId ?? "stage-progress";
  const overallId = overallTestId ?? `${rootTestId}-overall`;
  const stageId = stageTestId ?? `${rootTestId}-stage`;
  const liveRef = useRef<LiveMessageState>({ text: "", at: 0 });
  const throttled = throttleLiveMessage(
    liveRef.current,
    view.liveMessage,
    Date.now(),
  );
  liveRef.current = throttled.state;
  const showBars = view.completion === null;

  return (
    <div className={styles.root} data-testid={rootTestId}>
      {showBars && view.overall && view.overall.segments.length > 1 ? (
        <OverallProgress overall={view.overall} testId={overallId} />
      ) : null}
      {showBars && view.stage ? (
        <div className={styles.stageBlock}>
          <div className={styles.stageHeader}>
            <span className={styles.stageLabel}>{view.stage.label}</span>
            <span className={styles.stageMeta}>
              <span className={styles.stageCount}>{view.stage.countText}</span>
              {view.stage.rateText ? (
                <span className={styles.stageRate}>{view.stage.rateText}</span>
              ) : null}
              {view.stage.etaText ? (
                <span className={styles.stageEta}>{view.stage.etaText}</span>
              ) : null}
              {cancel ? (
                <button
                  type="button"
                  className={styles.cancel}
                  onClick={cancel.onCancel}
                  disabled={cancel.pending}
                  data-testid={cancel.testId ?? `${rootTestId}-cancel`}
                >
                  {cancel.pending ? cancel.pendingLabel : cancel.label}
                </button>
              ) : null}
            </span>
          </div>
          {view.stage.detail ? (
            <p className={styles.stageDetail}>{view.stage.detail}</p>
          ) : null}
          <div className={styles.stageRow}>
            <StageProgressBar stage={view.stage} testId={stageId} />
            <span className={styles.stagePercent}>
              {view.stage.fraction === null
                ? ""
                : `${Math.round(view.stage.fraction * 100)}%`}
            </span>
          </div>
          {view.stage.stalled ? (
            <p className={styles.stalled}>
              {view.stage.stalledText ?? "Still working — no progress in a while"}
            </p>
          ) : null}
          {view.stage.ticker ? (
            <p className={styles.ticker}>{view.stage.ticker}</p>
          ) : null}
        </div>
      ) : null}
      {view.completion ? (
        <Completion summary={view.completion} />
      ) : (
        <p
          className={styles.visuallyHidden}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {liveRef.current.text}
        </p>
      )}
    </div>
  );
}
