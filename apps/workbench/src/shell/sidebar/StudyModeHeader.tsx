import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { type ExamPlanOut } from "@fsrs-cards/api-client";

import { useServices } from "../PanelServicesContext";
import {
  examModeDescription,
  examModeReady,
  fallbackText,
} from "../studyModePlan";
import { loadStudyMode, saveStudyMode, type StudyMode } from "../studyMode";
import styles from "./Sidebar.module.css";

/**
 * The Study Mode switcher. SRS is always available; Exam starts an explicit
 * optimizer session only when the latest plan has a fresh, actionable queue.
 */
export function StudyModeHeader({ deckMenu }: { deckMenu?: ReactNode }) {
  const { client, events } = useServices();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState<StudyMode>(() => loadStudyMode());
  const [plan, setPlan] = useState<ExamPlanOut | null>(null);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [activeOptimizer, setActiveOptimizer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const loadPlan = useCallback(async () => {
    setPlanLoaded(false);
    const [latest, active] = await Promise.allSettled([
      client.getLatestExamPlan(),
      client.getActiveSession(),
    ]);
    setPlan(latest.status === "fulfilled" ? latest.value : null);
    setActiveOptimizer(
      active.status === "fulfilled" &&
        active.value?.session.mode === "optimizer",
    );
    setPlanLoaded(true);
  }, [client]);

  useEffect(() => {
    if (menuOpen) {
      void loadPlan();
    }
  }, [loadPlan, menuOpen]);

  useEffect(() => {
    return events.on("review.submitted", () => {
      // Any real review shifts the snapshot fingerprint; refetch on next open.
      setPlan(null);
      setPlanLoaded(false);
    });
  }, [events]);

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

  const examReady = examModeReady(plan, activeOptimizer);
  const effectiveMode: StudyMode = mode === "exam" && examReady ? "exam" : "srs";

  function select(next: StudyMode) {
    saveStudyMode(next);
    setMode(next);
    setMenuOpen(false);
  }

  async function startOptimizer() {
    setBusy(true);
    setError(null);
    try {
      const active = await client.getActiveSession();
      if (active?.session.mode === "optimizer") {
        setActiveOptimizer(true);
        events.emit("session.started", {
          sessionId: active.session.session_id,
        });
        select("exam");
        return;
      }
      const state = await client.startSession({
        filtered: false,
        optimizer: true,
        allow_ahead: false,
        start_ahead: false,
        ahead_horizon_days: 1,
      });
      if (state.session.mode === "optimizer") {
        saveStudyMode("exam");
        setMode("exam");
        setActiveOptimizer(true);
      } else {
        events.emit("status.hint", {
          text: fallbackText(state.session.coverage.optimizer_fallback),
        });
        saveStudyMode("srs");
        setMode("srs");
        setActiveOptimizer(false);
        setPlan(null);
        setPlanLoaded(false);
      }
      events.emit("session.started", {
        sessionId: state.session.session_id,
      });
      setMenuOpen(false);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not start the exam session.",
      );
    } finally {
      setBusy(false);
    }
  }

  const examDescription = examModeDescription(
    plan,
    planLoaded,
    activeOptimizer,
  );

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
          onClick={() => {
            setMenuOpen((open) => !open);
            setError(null);
          }}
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
              disabled={busy || !examReady}
              data-testid="study-mode-exam"
              onClick={() => void startOptimizer()}
            >
              <span className={styles.modeCheck} aria-hidden="true">
                {effectiveMode === "exam" ? "✓" : ""}
              </span>
              <span className={styles.modeOptionText}>
                <span className={styles.modeOptionTitle}>Exam optimized</span>
                <span className={styles.modeOptionDescription}>
                  {examDescription}
                </span>
              </span>
            </button>
            {error ? (
              <p className={styles.modeError} role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {deckMenu}
    </div>
  );
}
