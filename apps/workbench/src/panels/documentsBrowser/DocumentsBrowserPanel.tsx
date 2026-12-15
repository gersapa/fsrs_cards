import { HelpButton } from "../../shell/HelpButton";
import type { PanelProps } from "../../shell/types";
import styles from "./DocumentsBrowserPanel.module.css";

/**
 * Shell-only placeholder for the simpler document browser planned later.
 */
export function DocumentsBrowserPanel({ instance }: PanelProps) {
  return (
    <section
      className={styles.panel}
      data-testid="documents-browser-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>{instance.title}</p>
            <h1 className={styles.title}>Document browser</h1>
            <p className={styles.description}>
              A simpler browser for finding and filtering documents is planned
              for a later slice. This window is a placeholder.
            </p>
          </div>
          <div className={styles.headerActions}>
            <HelpButton
              topic="documents"
              subject="Document browser"
              hint="A simpler document browser is planned for a later slice."
            />
          </div>
        </header>
        <div className={styles.body}>
          <p className={styles.notice}>
            Nothing to browse yet. The document browser is not built in this
            slice.
          </p>
        </div>
      </div>
    </section>
  );
}
