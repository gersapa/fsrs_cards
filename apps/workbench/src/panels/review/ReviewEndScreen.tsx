import type { SessionStateOut } from "@fsrs-cards/api-client";

import type { AdHocReviewRequest } from "../../shell/adHocReview";
import type { ReviewScope } from "../../shell/reviewScope";
import {
  describeSessionScope,
  type DeckLabelLookup,
} from "../../shell/sessionLabel";
import {
  sessionLimitRows,
  sessionModeLabel,
  sessionTargetRows,
} from "../../shell/sessionMetrics";
import styles from "./ReviewEndScreen.module.css";

export interface ReviewEndScreenProps {
  mode: "session" | "stream";
  state: SessionStateOut | null;
  adHoc: AdHocReviewRequest | null;
  deckScope: ReviewScope;
  deckLabel: DeckLabelLookup;
  /** Cards graded in this run for a sessionless stream or an ad-hoc review. */
  reviewedInRun: number;
  onBack: () => void;
}

function endTitle(
  mode: "session" | "stream",
  adHoc: AdHocReviewRequest | null,
): string {
  if (adHoc) {
    return adHoc.mode === "cram" ? "Cram complete" : "Review complete";
  }
  return mode === "session" ? "Session complete" : "Review complete";
}

function endOrigin(
  mode: "session" | "stream",
  adHoc: AdHocReviewRequest | null,
  session: SessionStateOut["session"] | null,
): string {
  if (adHoc) {
    return adHoc.mode === "cram"
      ? "Cram"
      : adHoc.mode === "forced"
        ? "Ad-hoc review (forced)"
        : "Ad-hoc review";
  }
  return session ? sessionModeLabel(session.mode) : "Stream";
}

export function ReviewEndScreen({
  mode,
  state,
  adHoc,
  deckScope,
  deckLabel,
  reviewedInRun,
  onBack,
}: ReviewEndScreenProps) {
  const session = mode === "session" && state ? state.session : null;
  const counts = session && state
    ? [
        { key: "reviewed", label: "Reviewed", value: state.counts.reviewed },
        { key: "planned", label: "Planned", value: state.counts.planned },
        ...(state.counts.skipped > 0
          ? [{ key: "skipped", label: "Dropped", value: state.counts.skipped }]
          : []),
      ]
    : [{ key: "reviewed", label: "Reviewed", value: reviewedInRun }];
  const limits = session ? sessionLimitRows(session) : [];
  const targets = session ? sessionTargetRows(session) : [];
  const scopeLabel = adHoc
    ? adHoc.label
    : session
      ? describeSessionScope(session.scope, deckLabel)
      : deckScope.deckId
        ? deckScope.label
        : "All decks";

  return (
    <div className={styles.wrap}>
      <article className={styles.card} data-testid="review-complete">
        <header className={styles.header}>
          <p className={styles.eyebrow}>
            {endOrigin(mode, adHoc, session)}
          </p>
          <h2 className={styles.title}>{endTitle(mode, adHoc)}</h2>
          <p className={styles.scope} title={scopeLabel}>
            {scopeLabel}
          </p>
        </header>

        <section className={styles.section}>
          <dl className={styles.rows}>
            {counts.map((row) => (
              <div key={row.key} className={styles.row}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {limits.length > 0 ? (
          <section className={styles.section}>
            <dl className={styles.rows}>
              {limits.map((row) => (
                <div key={row.key} className={styles.row}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {targets.length > 0 ? (
          <section className={styles.section}>
            <dl className={styles.rows}>
              {targets.map((row) => (
                <div key={row.key} className={styles.row}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <div className={styles.actions}>
          <button
            className={styles.primary}
            type="button"
            data-testid="review-back-overview"
            onClick={onBack}
          >
            Back to Overview
          </button>
        </div>
      </article>
    </div>
  );
}
