import {
  gradeModelNotice,
  type GradeModelSummary,
} from "./examPlannerModel";
import styles from "./PersonalizationNotice.module.css";

/** Disclosure for the grade model the optimizer used for a plan or comparison. */
export function PersonalizationNotice({
  summary,
}: {
  summary: GradeModelSummary | null;
}) {
  const notice = gradeModelNotice(summary);
  if (notice === null) {
    return null;
  }
  const details = new Set(notice.details);
  const warnings = (summary?.warnings ?? []).filter(
    (warning) => !details.has(warning),
  );
  return (
    <aside
      className={styles.notice}
      data-testid="grade-model-notice"
      data-tone={notice.tone}
      role="note"
    >
      <strong className={styles.headline}>{notice.headline}</strong>
      {notice.details.length > 0 ? (
        <ul className={styles.details}>
          {notice.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
      {warnings.length > 0 ? (
        <ul className={styles.warnings}>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
}
