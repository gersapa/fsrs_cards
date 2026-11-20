import styles from "../TransferPanel.module.css";
import {
  exportSummaryLines,
  type ExportFormatId,
  type ExportSummaryData,
} from "./exportModel";

interface ExportSummaryProps {
  format: ExportFormatId;
  data: ExportSummaryData;
  loading: boolean;
  error: string | null;
}

/** Live counts before saving; the archive is built only after the click. */
export function ExportSummary({
  format,
  data,
  loading,
  error,
}: ExportSummaryProps) {
  const lines = exportSummaryLines(format, data);
  return (
    <section className={styles.section} data-testid="export-summary">
      <div className={styles.sectionHeader}>
        <h2>Summary</h2>
        <span className={styles.sectionMeta}>
          {loading ? "Calculating…" : "Before save"}
        </span>
      </div>
      <div className={styles.summary}>
        {lines.map((line) => (
          <p key={line} data-testid="export-summary-line">
            {line}
          </p>
        ))}
        {!loading && lines.length === 0 && !error ? (
          <p className={styles.hint}>
            No summary is available until the scope is complete.
          </p>
        ) : null}
        {error ? (
          <p className={styles.warning} data-testid="export-summary-error">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
