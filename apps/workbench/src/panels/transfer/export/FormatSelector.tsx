import styles from "../TransferPanel.module.css";
import {
  EXPORT_FORMATS,
  type ExportFormatId,
} from "./exportModel";

interface FormatSelectorProps {
  format: ExportFormatId;
  /** Why UWorld export is unavailable for the current scope, if it is. */
  fszcReason: string | null;
  disabled: boolean;
  onChange(format: ExportFormatId): void;
}

/** Five export formats in one choice group. UWorld is offered only when the
 * current scope resolves to one Multiple Choice note type. */
export function FormatSelector({
  format,
  fszcReason,
  disabled,
  onChange,
}: FormatSelectorProps) {
  return (
    <section className={styles.section} data-testid="export-format">
      <div className={styles.sectionHeader}>
        <h2>Format</h2>
        <span className={styles.sectionMeta}>
          One file per export; the save dialog chooses where it goes.
        </span>
      </div>
      <div
        className={styles.formatGrid}
        role="group"
        aria-label="Export format"
      >
        {EXPORT_FORMATS.map((option) => {
          const active = option.id === format;
          const unavailable = option.id === "fszc" && fszcReason !== null;
          return (
            <button
              key={option.id}
              type="button"
              className={`${styles.formatOption}${
                active ? ` ${styles.formatOptionActive}` : ""
              }`}
              aria-pressed={active}
              data-testid={`export-format-${option.id}`}
              disabled={disabled || unavailable}
              onClick={() => onChange(option.id)}
            >
              <span className={styles.formatName}>{option.label}</span>
              <span className={styles.formatMeta}>.{option.extension}</span>
              <span className={styles.formatDescription}>
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
      {fszcReason ? (
        <p className={styles.hint} data-testid="export-fszc-hint">
          {fszcReason} You can pick a deck under Deck archive to narrow the
          scope first.
        </p>
      ) : null}
    </section>
  );
}
