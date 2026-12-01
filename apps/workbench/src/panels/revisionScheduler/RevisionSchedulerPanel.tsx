import { HelpButton } from "../../shell/HelpButton";
import type { PanelProps } from "../../shell/types";
import styles from "./RevisionSchedulerPanel.module.css";

/**
 * Shell-only placeholder. The scheduler contract is designed with the user
 * before any backend is wired.
 */
export function RevisionSchedulerPanel({ instance }: PanelProps) {
  return (
    <section
      className={styles.panel}
      data-testid="revision-scheduler-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>{instance.title}</p>
            <h1 className={styles.title}>Revision Scheduler</h1>
            <p className={styles.description}>
              Turn a revision scenario into a dated study plan. This window is a
              placeholder while the scheduler contract is designed.
            </p>
          </div>
          <div className={styles.headerActions}>
            <HelpButton
              topic="revision-simulator"
              subject="Revision Scheduler"
              hint="Plan dated revision work from an exam scenario. Available in a later slice."
            />
          </div>
        </header>
        <div className={styles.body}>
          <p className={styles.notice}>
            Nothing is scheduled yet. The Scheduler will be built on the reset
            optimizer library.
          </p>
        </div>
      </div>
    </section>
  );
}
