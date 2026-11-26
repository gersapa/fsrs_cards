import type { ReactNode } from "react";

import styles from "./ReviewPanel.module.css";

export interface ReviewActionBarProps {
  primary: ReactNode;
  tools?: ReactNode;
  withSidebar?: boolean;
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
}: ReviewActionBarProps) {
  return (
    <div
      className={`${styles.actionBar} ${
        withSidebar ? styles.actionBarWithSidebar : ""
      }`}
    >
      <div className={styles.actionPrimary}>{primary}</div>
      {tools ? <div className={styles.actionTools}>{tools}</div> : null}
    </div>
  );
}
