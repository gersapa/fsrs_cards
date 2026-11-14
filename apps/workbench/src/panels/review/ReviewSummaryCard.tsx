import type { OverviewStatsOut } from "@fsrs-cards/api-client";
import type { ReactNode, RefObject } from "react";

import type {
  ReviewSummaryModel,
  SummaryCount,
  SummaryMetric,
} from "./reviewSummary";
import styles from "./ReviewSummary.module.css";

export interface ReviewSummaryProps {
  model: ReviewSummaryModel;
  workload: OverviewStatsOut | null;
  workloadLoading: boolean;
  emptyMessage: string | null;
  canStart: boolean;
  busy: boolean;
  nextCardRef: RefObject<HTMLButtonElement | null>;
  onNextCard: () => void;
  aheadSection?: ReactNode;
}

const TONE_CLASS: Record<
  NonNullable<SummaryCount["tone"]>,
  string | undefined
> = {
  due: styles.toneDue,
  learning: styles.toneLearning,
  review: styles.toneReview,
  new: styles.toneNew,
};

function minutesLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return "under a minute";
  }
  return `${Math.round(minutes)} min`;
}

function WorkloadRows({ workload }: { workload: OverviewStatsOut }) {
  const rows: SummaryMetric[] = [
    {
      key: "workload",
      label: "Estimated workload",
      value: minutesLabel(workload.minutes_remaining),
    },
  ];
  if (workload.done_in_days !== null) {
    rows.push({
      key: "done-in",
      label: "Done in",
      value:
        workload.done_in_days === 0
          ? "today"
          : `${workload.done_in_days} day${workload.done_in_days === 1 ? "" : "s"}`,
    });
  }
  if (workload.done_on) {
    rows.push({ key: "done-on", label: "Done on", value: workload.done_on });
  }
  return (
    <dl className={styles.rows}>
      {rows.map((row) => (
        <div key={row.key} className={styles.row}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ReviewSummary({
  model,
  workload,
  workloadLoading,
  emptyMessage,
  canStart,
  busy,
  nextCardRef,
  onNextCard,
  aheadSection,
}: ReviewSummaryProps) {
  return (
    <div className={styles.wrap} data-testid="review-summary">
      <article className={styles.card}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Review</p>
          <h2 className={styles.title} title={model.title}>
            {model.title}
          </h2>
          <p className={styles.origin}>{model.origin}</p>
        </header>

        {model.counts.length > 0 ? (
          <section className={styles.section}>
            <dl className={styles.rows}>
              {model.counts.map((row) => (
                <div key={row.key} className={styles.row}>
                  <dt>{row.label}</dt>
                  <dd className={row.tone ? TONE_CLASS[row.tone] : undefined}>
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {model.limits.length > 0 ? (
          <section className={styles.section}>
            <dl className={styles.rows}>
              {model.limits.map((row) => (
                <div key={row.key} className={styles.row}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {model.targets.length > 0 ? (
          <section className={styles.section}>
            <dl className={styles.rows}>
              {model.targets.map((row) => (
                <div key={row.key} className={styles.row}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {workload ? (
          <section className={styles.section}>
            <WorkloadRows workload={workload} />
          </section>
        ) : workloadLoading ? (
          <p className={styles.note}>Calculating workload…</p>
        ) : model.workloadScope === null ? (
          <p className={styles.note}>
            Workload estimate is unavailable for this scope.
          </p>
        ) : null}

        {model.note ? <p className={styles.note}>{model.note}</p> : null}
        {emptyMessage ? (
          <p className={styles.empty} data-testid="review-summary-empty">
            {emptyMessage}
          </p>
        ) : null}
        {aheadSection}

        {canStart ? (
          <button
            ref={nextCardRef}
            className={styles.nextButton}
            type="button"
            data-testid="review-summary-next"
            disabled={busy}
            onClick={onNextCard}
          >
            Next card
          </button>
        ) : null}
      </article>
    </div>
  );
}
