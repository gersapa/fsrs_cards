import { HelpButton } from "../../shell/HelpButton";
import type { PanelProps } from "../../shell/types";
import styles from "./RevisionSimulatorPanel.module.css";

/**
 * Shell-only placeholder. The previous live simulator was retired with the
 * backend; it will be rebuilt on the reset optimizer library.
 */
export function RevisionSimulatorPanel({ instance }: PanelProps) {
  return (
    <section
      className={styles.panel}
      data-testid="revision-simulator-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>{instance.title}</p>
            <h1 className={styles.title}>Revision Simulator</h1>
            <p className={styles.description}>
              Explore forward and backward revision scenarios. This window is a
              placeholder while the simulator is rebuilt.
            </p>
          </div>
          <div className={styles.headerActions}>
            <HelpButton
              topic="revision-simulator"
              subject="Revision Simulator"
              hint="Compare revision scenarios against an exam date. Available in a later slice."
            />
          </div>
        </header>
        <div className={styles.body}>
          <p className={styles.notice}>
            No simulation runs yet. The Simulator will be rebuilt on the reset
            optimizer library.
          </p>
        </div>
      </div>
    </section>
  );
}
