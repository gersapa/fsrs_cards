import type { ReactNode } from "react";

import styles from "./Sidebar.module.css";

/**
 * The study header. FSRS due-based queues are the only scheduling mode; the
 * former Exam optimized mode and its session budget were removed with the
 * Exam planner.
 */
export function StudyModeHeader({ deckMenu }: { deckMenu?: ReactNode }) {
  return (
    <div className={styles.studyHeader}>
      <span className={styles.modeLabel} data-testid="study-mode-label">
        SRS optimized
      </span>
      {deckMenu}
    </div>
  );
}
