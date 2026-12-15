import { HelpButton } from "../../shell/HelpButton";
import type { PanelProps } from "../../shell/types";
import styles from "./DocumentsReadPanel.module.css";

/**
 * Shell-only placeholder. The document reading summary and scheduler are
 * planned later; no reading state or backend is wired in this slice.
 */
export function DocumentsReadPanel({ instance }: PanelProps) {
  return (
    <section
      className={styles.panel}
      data-testid="documents-read-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>{instance.title}</p>
            <h1 className={styles.title}>Read documents</h1>
            <p className={styles.description}>
              Start a reading session from a summary page, then read the
              documents the reading algorithm schedules. This window is a
              placeholder while the document scheduler is designed.
            </p>
          </div>
          <div className={styles.headerActions}>
            <HelpButton
              topic="documents"
              subject="Read documents"
              hint="Reading summaries and scheduled reading are planned for a later slice."
            />
          </div>
        </header>
        <div className={styles.body}>
          <p className={styles.notice}>
            Nothing is scheduled yet. The document scheduler is not built in
            this slice.
          </p>
        </div>
      </div>
    </section>
  );
}
