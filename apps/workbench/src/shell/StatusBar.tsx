import styles from "./StatusBar.module.css";

export function StatusBar({
  activeTitle,
  hint = null,
  libraryLabel = "Local library",
}: {
  activeTitle: string;
  hint?: string | null;
  libraryLabel?: string;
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
      <span className={styles.item}>{libraryLabel}</span>
      <span className={styles.item}>Ready</span>
    </footer>
  );
}
