import styles from "./StatusBar.module.css";

export interface StatusBarChip {
  label: string;
  tone: "normal" | "warn" | "error";
  title?: string;
  onClick?: () => void;
}

export function StatusBar({
  activeTitle,
  hint = null,
  libraryLabel = "Local library",
  chip = null,
}: {
  activeTitle: string;
  hint?: string | null;
  libraryLabel?: string;
  chip?: StatusBarChip | null;
}) {
  const toneClass =
    chip?.tone === "warn"
      ? styles.chipWarn
      : chip?.tone === "error"
        ? styles.chipError
        : styles.chipNormal;
  return (
    <footer className={styles.bar} data-testid="status-bar">
      <span className={styles.item}>FSRS Cards</span>
      <span className={styles.item}>{activeTitle}</span>
      <span className={styles.spacer} />
      {chip ? (
        <button
          type="button"
          className={`${styles.chip} ${toneClass}`}
          data-testid="semantic-index-chip"
          title={chip.title ?? chip.label}
          onClick={chip.onClick}
        >
          {chip.label}
        </button>
      ) : null}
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
