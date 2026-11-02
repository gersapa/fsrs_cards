import styles from "./StatusBar.module.css";

export function StatusBar({
  activeTitle,
  hint = null,
}: {
  activeTitle: string;
  hint?: string | null;
}) {
  return (
    <footer className={styles.bar} data-testid="status-bar">
      <span className={styles.item}>FSRS Cards</span>
      <span className={styles.item}>{activeTitle}</span>
      <span className={styles.spacer} />
      {hint ? (
        <span className={styles.hint} data-testid="status-hint">
          {hint}
        </span>
      ) : null}
      <span className={styles.item}>Local library</span>
      <span className={styles.item}>Ready</span>
    </footer>
  );
}
