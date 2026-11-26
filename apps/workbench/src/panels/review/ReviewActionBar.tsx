import type { ReactNode } from "react";

import styles from "./ReviewPanel.module.css";

export interface ReviewActionBarProps {
  primary: ReactNode;
  tools?: ReactNode;
  withSidebar?: boolean;
  /** The selected grading style class, applied to the single-action slot. */
  styleClassName?: string;
  gradingStyle?: string;
}

/**
 * The one fixed action slot for Review: Next card on the summary and graded
 * pause, Show answer on the front, and the four ratings on the answer side.
 * The primary row and the card tools stay on the same baseline.
 */
export function ReviewActionBar({
  primary,
  tools,
  withSidebar = false,
  styleClassName = "",
  gradingStyle,
}: ReviewActionBarProps) {
  return (
    <div
      className={`${styles.actionBar} ${
        withSidebar ? styles.actionBarWithSidebar : ""
      }`}
      data-testid="review-action-bar"
      data-grading-style={gradingStyle}
    >
      <div className={`${styles.actionPrimary} ${styleClassName}`}>
        {primary}
      </div>
      {tools ? <div className={styles.actionTools}>{tools}</div> : null}
    </div>
  );
}
