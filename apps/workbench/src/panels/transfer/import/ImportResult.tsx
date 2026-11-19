import type { ImportReport } from "@fsrs-cards/api-client";

import styles from "../TransferPanel.module.css";

interface ImportResultProps {
  report: ImportReport;
  onReview(): void;
}

/**
 * Compact result summary. Slice 11 replaces this with the unified import log
 * and Browser handoff.
 */
export function ImportResult({ report, onReview }: ImportResultProps) {
  const errors = report.errors ?? [];
  const warnings = report.warnings ?? [];
  const groups = report.groups;
  const reviewable = (report.added ?? 0) + (report.updated ?? 0) > 0;

  return (
    <section className={styles.section} data-testid="import-report">
      <div className={styles.sectionHeader}>
        <h2>Import result</h2>
      </div>
      {report.cancelled ? (
        <p className={styles.warning} data-testid="import-cancelled">
          {report.rolled_back
            ? "Import cancelled. No changes were made."
            : "Import cancelled. Notes already committed remain."}
        </p>
      ) : null}
      <p className={styles.message}>
        {report.added ?? 0} added · {report.updated ?? 0} updated ·{" "}
        {report.unchanged ?? 0} unchanged · {report.ignored ?? 0} ignored ·{" "}
        {report.skipped ?? 0} skipped
        {report.total_rows
          ? ` · ${report.total_rows} row${report.total_rows === 1 ? "" : "s"}`
          : ""}
      </p>
      {groups ? (
        <p className={styles.hint} data-testid="import-groups">
          New {groups.new?.count ?? 0} · Updated{" "}
          {groups.updated?.count ?? 0} · Skipped{" "}
          {groups.skipped?.count ?? 0} · Failed {groups.failed?.count ?? 0}
        </p>
      ) : null}
      {errors.length > 0 ? (
        <details open>
          <summary>
            {report.errors_total ?? errors.length} error
            {(report.errors_total ?? errors.length) === 1 ? "" : "s"}
          </summary>
          <ul className={styles.issues}>
            {errors.slice(0, 10).map((issue, index) => (
              <li key={`${issue.code}-${index}`}>
                {issue.row ? `row ${issue.row}: ` : ""}
                {issue.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {warnings.length > 0 ? (
        <details>
          <summary>
            {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </summary>
          <ul className={styles.issues}>
            {warnings.slice(0, 10).map((issue, index) => (
              <li key={`${issue.code}-${index}`}>
                {issue.row ? `row ${issue.row}: ` : ""}
                {issue.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {reviewable ? (
        <div className={styles.actions}>
          <button
            className={styles.primary}
            data-testid="review-imported"
            type="button"
            onClick={onReview}
          >
            Review these cards
          </button>
        </div>
      ) : null}
    </section>
  );
}
