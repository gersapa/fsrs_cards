import type { ReactNode } from "react";

import styles from "./ReviewPanel.module.css";

export interface ReviewActionBarProps {
  primary: ReactNode;
  tools?: ReactNode;
  withSidebar?: boolean;
  /** The selected grading style class, applied to the single-action slot. */
  styleClassName?: string;
  gradingStyle?: string;
  /** Theater slim chrome: status meta docked bottom-left with the buttons. */
  dockStart?: ReactNode;
  /** Theater slim chrome: timer docked bottom-right with the buttons. */
  dockEnd?: ReactNode;
}

/**
 * The one fixed action slot for Review: Next card on the summary and graded
 * pause, Show answer on the front, and the four ratings on the answer side.
 * The primary row and the card tools stay on the same baseline. In Theater's
 * slim chrome the dock nodes sit at the outer bottom corners on that same
 * baseline without shifting the centered buttons.
 */
export function ReviewActionBar({
  primary,
  tools,
  withSidebar = false,
  styleClassName = "",
  gradingStyle,
  dockStart,
  dockEnd,
}: ReviewActionBarProps) {
  return (
    <div
      className={`${styles.actionBar} ${
        withSidebar ? styles.actionBarWithSidebar : ""
      }`}
      data-testid="review-action-bar"
      data-grading-style={gradingStyle}
    >
      {dockStart ? (
        <div className={styles.actionDockStart}>{dockStart}</div>
      ) : null}
      <div className={styles.actionCenter}>
        <div className={`${styles.actionPrimary} ${styleClassName}`}>
          {primary}
        </div>
        {tools ? <div className={styles.actionTools}>{tools}</div> : null}
      </div>
      {dockEnd ? <div className={styles.actionDockEnd}>{dockEnd}</div> : null}
    </div>
  );
}
