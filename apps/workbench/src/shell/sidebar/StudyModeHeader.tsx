import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  FsrsCardsApiError,
  type ExamPlanOut,
  type SessionStateOut,
} from "@fsrs-cards/api-client";

import {
  SessionBudget,
  type OptimizerSessionBudgetView,
} from "./SessionBudget";
import { useServices } from "../PanelServicesContext";
import {
  OPTIMIZER_ROLLOVER_REASON,
  examModeDescription,
  examModeReady,
  fallbackText,
  rolloverHint,
} from "../studyModePlan";
import {
  refreshPlanOnce,
  rolloverOptimizerSession,
} from "../optimizerRollover";
import { loadStudyMode, saveStudyMode, type StudyMode } from "../studyMode";
import styles from "./Sidebar.module.css";

type SessionWithOptimizerBudget = SessionStateOut["session"] & {
  optimizer_budget?: OptimizerSessionBudgetView | null;
};

/**
 * Read the typed budget field; it is optional until the regenerated contract
 * lands, so the shell does not depend on a hand-edited schema.
 */
function optimizerBudgetOf(
  state: SessionStateOut | null | undefined,
): OptimizerSessionBudgetView | null {
  return (
    (state?.session as SessionWithOptimizerBudget | undefined)
      ?.optimizer_budget ?? null
  );
}

/**
 * The Study Mode switcher. SRS is always available; Exam starts (or resumes)
 * an explicit optimizer session. A stale, empty-day, or exhausted plan gets
 * exactly one rolling replan when the user starts it (ADR 0181).
 */
export function StudyModeHeader({ deckMenu }: { deckMenu?: ReactNode }) {
  const { client, events } = useServices();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState<StudyMode>(() => loadStudyMode());
  const [plan, setPlan] = useState<ExamPlanOut | null>(null);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [activeOptimizer, setActiveOptimizer] = useState(false);
  const [activeState, setActiveState] = useState<SessionStateOut | null>(null);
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
    const activeValue = active.status === "fulfilled" ? active.value : null;
    setActiveState(activeValue);
    setActiveOptimizer(activeValue?.session.mode === "optimizer");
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
    const offStarted = events.on("session.started", ({ sessionId }) => {
      setMode(loadStudyMode());
      void client
        .getLatestExamPlan()
        .then((next) => {
          setPlan(next);
          setPlanLoaded(true);
        })
        .catch(() => {});
      void client
        .getSession(sessionId)
        .then((state) => {
          setActiveState(state);
          setActiveOptimizer(state.session.mode === "optimizer");
        })
        .catch(() => {});
    });
    const offEnded = events.on("session.ended", () => {
      setActiveState(null);
      setActiveOptimizer(false);
    });
    const offReplanned = events.on(
      "session.queueReplanned",
      ({ sessionId }) => {
        void client
          .getSession(sessionId)
          .then((state) => {
            setActiveState(state);
            setActiveOptimizer(state.session.mode === "optimizer");
          })
          .catch(() => {});
      },
    );
    return () => {
      offStarted();
      offEnded();
      offReplanned();
    };
  }, [client, events]);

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
  const activeBudget = optimizerBudgetOf(activeState);
  const effectiveMode: StudyMode = mode === "exam" && examReady ? "exam" : "srs";

  function select(next: StudyMode) {
    saveStudyMode(next);
    setMode(next);
    setMenuOpen(false);
  }

  function applyStartedState(
    state: SessionStateOut,
    fallbackReason?: string,
  ): void {
    setActiveState(state);
    if (state.session.mode === "optimizer") {
      saveStudyMode("exam");
      setMode("exam");
      setActiveOptimizer(true);
    } else {
      events.emit("status.hint", {
        text: fallbackText(
          fallbackReason ?? state.session.coverage.optimizer_fallback,
        ),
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
  }

  async function startOptimizer() {
    setBusy(true);
    setError(null);
    try {
      const active = await client.getActiveSession();
      const latest = await client.getLatestExamPlan();
      if (active?.session.mode === "optimizer") {
        const today = latest?.budget?.study_date ?? null;
        const sessionDay = optimizerBudgetOf(active)?.study_day ?? null;
        // No day for today in the latest plan means the stored day has passed
        // (a same-day session always starts from a plan with a today budget).
        const dayChanged =
          sessionDay !== null && today !== null
            ? sessionDay !== today
            : today === null;
        if (!dayChanged) {
          setActiveState(active);
          setActiveOptimizer(true);
          events.emit("session.started", {
            sessionId: active.session.session_id,
          });
          select("exam");
          return;
        }
        // Day rollover: close the stranded session, refresh once, start again.
        await client.endSession(active.session.session_id, {
          reason: OPTIMIZER_ROLLOVER_REASON,
        });
        events.emit("session.ended", {
          sessionId: active.session.session_id,
          status: "ended",
        });
        events.emit("status.hint", { text: rolloverHint() });
      }
      try {
        await refreshPlanOnce(client, events, latest, {
          allowBudgetExhausted: true,
        });
      } catch {
        // ADR 0181: a failed refresh degrades to the normal queue, typed.
        applyStartedState(
          await client.startSession({
            filtered: false,
            optimizer: false,
            allow_ahead: false,
            start_ahead: false,
            ahead_horizon_days: 1,
          }),
          "optimizer_refresh_failed",
        );
        return;
      }
      const state = await client.startSession({
        filtered: false,
        optimizer: true,
        allow_ahead: false,
        start_ahead: false,
        ahead_horizon_days: 1,
      });
      applyStartedState(state);
    } catch (caught) {
      if (
        caught instanceof FsrsCardsApiError &&
        caught.code === "optimizer_session_expired"
      ) {
        // One rollover attempt; a second failure degrades to the normal queue.
        try {
          applyStartedState(
            (
              await rolloverOptimizerSession(client, events, {
                allowBudgetExhausted: true,
              })
            ).state,
          );
        } catch {
          try {
            applyStartedState(
              await client.startSession({
                filtered: false,
                optimizer: false,
                allow_ahead: false,
                start_ahead: false,
                ahead_horizon_days: 1,
              }),
              "optimizer_rollover_failed",
            );
          } catch (fallbackError) {
            setError(
              fallbackError instanceof Error
                ? fallbackError.message
                : "Could not start a review session.",
            );
          }
        }
        return;
      }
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
          {activeOptimizer && activeBudget ? (
            <span
              data-testid="study-mode-budget"
              style={{ fontSize: 10, color: "var(--text-muted)" }}
            >
              {activeBudget.attempts_used}/{activeBudget.attempt_cap}
            </span>
          ) : null}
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
            {activeOptimizer && activeState ? (
              <SessionBudget
                budget={activeBudget}
                items={activeState.items}
              />
            ) : null}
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
