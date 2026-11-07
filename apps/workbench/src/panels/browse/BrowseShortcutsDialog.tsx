import { HelpButton } from "../../shell/HelpButton";
import { BROWSE_SHORTCUT_ROWS } from "./browseShortcuts";
import styles from "./BrowsePanel.module.css";

/** A static key map for the Browse pane. */
export function BrowseShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className={styles.modalBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Keyboard shortcuts</h2>
          <div className={styles.modalActions}>
            <HelpButton
              topic="browse"
              subject="Browse shortcuts"
              hint="Keys for moving, selecting, and acting on cards in Browse."
            />
            <button
              type="button"
              className={styles.removeSaved}
              aria-label="Close keyboard shortcuts"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>
        <table className={styles.shortcutTable}>
          <thead>
            <tr>
              <th scope="col">Keys</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {BROWSE_SHORTCUT_ROWS.map((row) => (
              <tr key={row.keys}>
                <td>
                  <code>{row.keys}</code>
                </td>
                <td>{row.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className={styles.modalActions}>
          <button type="button" className={styles.searchButton} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
