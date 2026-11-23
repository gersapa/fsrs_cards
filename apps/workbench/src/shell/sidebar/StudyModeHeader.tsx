import { useEffect, useRef, useState, type ReactNode } from "react";

import { saveStudyMode, type StudyMode } from "../studyMode";
import styles from "./Sidebar.module.css";

/**
 * The Study Mode switcher. SRS is the scheduling owner today; Exam is
 * registered but dormant, so it stays visible and disabled until the new exam
 * optimizer ships.
 */
export function StudyModeHeader({ deckMenu }: { deckMenu?: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element).closest("[data-study-mode-menu]")) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const effectiveMode: StudyMode = "srs";

  function select(next: StudyMode) {
    saveStudyMode(next);
    setMenuOpen(false);
  }

  return (
    <div className={styles.studyHeader}>
      <div className={styles.modeWrap} ref={wrapRef} data-study-mode-menu>
        <button
          type="button"
          className={styles.modeButton}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Study mode"
          data-testid="study-mode-button"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className={styles.modeLabel}>SRS optimized</span>
          <span className={styles.modeCaret} aria-hidden="true">
            ⌄
          </span>
        </button>
        {menuOpen ? (
          <div
            className={styles.modeMenu}
            role="menu"
            aria-label="Study mode"
            data-testid="study-mode-menu"
          >
            <p className={styles.modeMenuHeading}>Study Mode</p>
            <button
              type="button"
              role="menuitemradio"
              aria-checked
              className={styles.modeOption}
              data-testid="study-mode-srs"
              onClick={() => select("srs")}
            >
              <span className={styles.modeCheck} aria-hidden="true">
                ✓
              </span>
              <span className={styles.modeOptionText}>
                <span className={styles.modeOptionTitle}>SRS optimized</span>
                <span className={styles.modeOptionDescription}>
                  FSRS due-based queues. Always available.
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={false}
              className={styles.modeOption}
              disabled
              data-testid="study-mode-exam"
              onClick={() => select("exam")}
            >
              <span className={styles.modeCheck} aria-hidden="true" />
              <span className={styles.modeOptionText}>
                <span className={styles.modeOptionTitle}>Exam optimized</span>
                <span className={styles.modeOptionDescription}>
                  Exam-optimized review is coming soon.
                </span>
              </span>
            </button>
          </div>
        ) : null}
      </div>
      {deckMenu}
    </div>
  );
}
