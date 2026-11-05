import type { PlanOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useServices } from "../PanelServicesContext";
import {
  loadStudyMode,
  saveStudyMode,
  type StudyMode,
} from "../studyMode";
import styles from "./Sidebar.module.css";

/**
 * The Study Mode switcher. SRS is the scheduling owner today; Exam is
 * registered but dormant, so selecting it only records the preference and
 * explains that queues are unchanged.
 */
export function StudyModeHeader({ deckMenu }: { deckMenu?: ReactNode }) {
  const { client, events } = useServices();
  const [mode, setMode] = useState<StudyMode>(() => loadStudyMode());
  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const refreshPlan = useCallback(async () => {
    try {
      setPlan(await client.getLatestPlan());
    } catch {
      setPlan(null);
    }
  }, [client]);

  useEffect(() => {
    void refreshPlan();
  }, [refreshPlan]);

  useEffect(() => {
    if (menuOpen) {
      void refreshPlan();
    }
  }, [menuOpen, refreshPlan]);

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

  const effectiveMode: StudyMode = mode === "exam" && plan ? "exam" : "srs";
  const examEnabled = plan !== null;
  const stale = plan?.stale != null;

  function select(next: StudyMode) {
    setMode(next);
    saveStudyMode(next);
    setMenuOpen(false);
    if (next === "exam") {
      events.emit("status.hint", {
        text: "Exam-optimized review is not implemented yet; queues still follow FSRS.",
      });
    }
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
          <span className={styles.modeLabel}>
            {effectiveMode === "exam" ? "Exam optimized" : "SRS optimized"}
          </span>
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
              aria-checked={effectiveMode === "srs"}
              className={styles.modeOption}
              data-testid="study-mode-srs"
              onClick={() => select("srs")}
            >
              <span className={styles.modeCheck} aria-hidden="true">
                {effectiveMode === "srs" ? "✓" : ""}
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
              aria-checked={effectiveMode === "exam"}
              className={styles.modeOption}
              disabled={!examEnabled}
              data-testid="study-mode-exam"
              onClick={() => select("exam")}
            >
              <span className={styles.modeCheck} aria-hidden="true">
                {effectiveMode === "exam" ? "✓" : ""}
              </span>
              <span className={styles.modeOptionText}>
                <span className={styles.modeOptionTitle}>Exam optimized</span>
                <span className={styles.modeOptionDescription}>
                  {examEnabled
                    ? "Plan-driven review (coming soon)."
                    : "Set a study plan in Planner to enable."}
                </span>
              </span>
            </button>
            {stale ? (
              <p className={styles.modeNote}>
                The latest plan is stale; examine the Planner to replan or
                continue with it.
              </p>
            ) : null}
            {examEnabled ? (
              <p className={styles.modeNote}>
                Exam-optimized review rules are not implemented yet; selecting
                it does not change queues or scheduling.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {deckMenu}
    </div>
  );
}
