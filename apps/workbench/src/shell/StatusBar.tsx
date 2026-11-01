import styles from "./StatusBar.module.css";

export function StatusBar({ activeTitle }: { activeTitle: string }) {
  return (
    <footer className={styles.bar} data-testid="status-bar">
      <span className={styles.item}>FSRS Cards</span>
      <span className={styles.item}>{activeTitle}</span>
      <span className={styles.spacer} />
      <span className={styles.item}>Local library</span>
      <span className={styles.item}>Ready</span>
    </footer>
  );
}
