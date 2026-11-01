import type {
  PresetOptionsOut,
  PresentationOut,
  PreviewOut,
  ReviewLogOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./ReviewPanel.module.css";

const STATS_OPEN_KEY = "fsrs-cards.review.stats-open.v1";

function readStatsOpen(): boolean {
  try {
    return localStorage.getItem(STATS_OPEN_KEY) === "true";
  } catch {
    return false;
  }
}

function persistStatsOpen(open: boolean): void {
  try {
    localStorage.setItem(STATS_OPEN_KEY, open ? "true" : "false");
  } catch {
    // Blocked storage must not break the review.
  }
}

const STATE_LABELS = ["New", "Learning", "Review", "Relearning"] as const;
const RATING_LABELS: Record<number, string> = {
  1: "Again",
  2: "Hard",
  3: "Good",
  4: "Easy",
};

function formatInterval(seconds: number): string {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  if (seconds < 3600) {
    return `${Math.round(seconds / 60)}m`;
  }
  if (seconds < 86400) {
    return `${Math.round(seconds / 3600)}h`;
  }
  return `${Math.round(seconds / 86400)}d`;
}

function currentItem(state: SessionStateOut | null): SessionItemOut | null {
  if (!state) {
    return null;
  }
  return state.items.find((item) => item.item_id === state.next_item_id) ?? null;
}

export function ReviewPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [state, setState] = useState<SessionStateOut | null>(null);
  const [preview, setPreview] = useState<PreviewOut | null>(null);
  const [presentation, setPresentation] = useState<PresentationOut | null>(null);
  const [history, setHistory] = useState<ReviewLogOut[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [presetOptions, setPresetOptions] = useState<PresetOptionsOut | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [reminder, setReminder] = useState<string | null>(null);
  const shownAtRef = useRef(0);
  const frozenMsRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aheadHorizon, setAheadHorizon] = useState(1);
  const [aheadTarget, setAheadTarget] = useState("");
  const [aheadBusy, setAheadBusy] = useState(false);
  const [aheadError, setAheadError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(readStatsOpen);
  const servedCardRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const active = await client.getActiveSession();
      if (active) {
        setState(active);
      } else {
        const sessions = await client.listSessions(1);
        if (sessions[0]?.status === "paused") {
          setState(await client.getSession(sessions[0].session_id));
        } else {
          setState(null);
        }
      }
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load the session.");
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
    const offStarted = events.on("session.started", () => {
      void load();
    });
    return offStarted;
  }, [events, load]);

  const item = currentItem(state);
  const cardId = item?.card_id ?? null;
  const isMultipleChoice = item?.content.note_type === "multiple_choice";
  const displayKey = state ? `${state.session.session_id}:${cardId}` : cardId;
  const shownKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cardId) {
      setRevealed(false);
      setPresentation(null);
      setPreview(null);
      setHistory([]);
      servedCardRef.current = null;
      shownKeyRef.current = null;
      shownAtRef.current = 0;
      frozenMsRef.current = null;
      setElapsedMs(0);
      setReminder(null);
      return;
    }
    if (shownKeyRef.current !== displayKey) {
      shownKeyRef.current = displayKey;
      setRevealed(false);
      setPresentation(null);
      shownAtRef.current = Date.now();
      frozenMsRef.current = null;
      setElapsedMs(0);
      setReminder(null);
    }
    let mounted = true;
    if (isMultipleChoice && state) {
      if (servedCardRef.current !== displayKey) {
        servedCardRef.current = displayKey;
        client
          .servePresentation({
            card_id: cardId,
            session_id: state.session.session_id,
          })
          .then((served) => {
            if (mounted) {
              setPresentation(served);
            }
          })
          .catch((caught: unknown) => {
            if (mounted) {
              setError(
                caught instanceof Error ? caught.message : "Could not serve the card.",
              );
            }
          });
      }
    } else {
      servedCardRef.current = null;
    }
    Promise.all([client.previewReview(cardId), client.getCardHistory(cardId, 5)])
      .then(([previewResult, historyResult]) => {
        if (mounted) {
          setPreview(previewResult);
          setHistory(historyResult);
        }
      })
      .catch(() => {
        if (mounted) {
          setPreview(null);
          setHistory([]);
        }
      });
    return () => {
      mounted = false;
    };
  }, [cardId, client, displayKey, isMultipleChoice, state]);

  const presetId = item?.preset_id ?? null;
  useEffect(() => {
    if (!presetId) {
      setPresetOptions(null);
      return;
    }
    let active = true;
    void client
      .getPresetOptions(presetId)
      .then((options) => {
        if (active) {
          setPresetOptions(options);
        }
      })
      .catch(() => {
        if (active) {
          setPresetOptions(null);
        }
      });
    return () => {
      active = false;
    };
  }, [client, presetId]);

  useEffect(() => {
    if (
      !presetOptions?.show_timer ||
      !item ||
      frozenMsRef.current !== null
    ) {
      return;
    }
    const update = () =>
      setElapsedMs(
        Math.max(0, Date.now() - (shownAtRef.current || Date.now())),
      );
    update();
    const handle = window.setInterval(update, 250);
    return () => window.clearInterval(handle);
  }, [item, presetOptions?.show_timer, revealed]);

  useEffect(() => {
    if (
      revealed &&
      presetOptions?.stop_timer_on_answer &&
      frozenMsRef.current === null &&
      shownAtRef.current > 0
    ) {
      frozenMsRef.current = Date.now() - shownAtRef.current;
      setElapsedMs(frozenMsRef.current);
    }
  }, [presetOptions?.stop_timer_on_answer, revealed]);

  useEffect(() => {
    if (!item || !presetOptions || revealed) {
      return;
    }
    const seconds = presetOptions.auto_advance_question_seconds;
    if (seconds <= 0) {
      return;
    }
    const handle = window.setTimeout(() => {
      if (presetOptions.auto_advance_question_action === "show_reminder") {
        setReminder("Reminder: reveal the answer when you are ready.");
      } else {
        setRevealed(true);
      }
    }, seconds * 1000);
    return () => window.clearTimeout(handle);
  }, [item, presetOptions, revealed]);

  async function chooseOption(optionId: string) {
    if (!presentation || presentation.answered_at !== null) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const answered = await client.answerPresentation(presentation.presentation_id, {
        selected_option_id: optionId,
      });
      setPresentation(answered);
      setRevealed(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not record the answer.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(rating: number) {
    if (!state || !item) {
      return;
    }
    const elapsed =
      frozenMsRef.current ??
      (shownAtRef.current > 0 ? Date.now() - shownAtRef.current : 0);
    const maxSeconds = presetOptions?.max_answer_seconds ?? 0;
    const durationMs =
      maxSeconds > 0 ? Math.min(elapsed, maxSeconds * 1000) : elapsed;
    setBusy(true);
    setError(null);
    try {
      const result = await client.submitReview({
        session_id: state.session.session_id,
        card_id: item.card_id,
        rating,
        expected_version: undefined,
        duration_ms: Math.max(0, Math.round(durationMs)),
        ...(isMultipleChoice && presentation !== null
          ? { presentation_id: presentation.presentation_id }
          : {}),
      });
      setState(result.session);
      setRevealed(false);
      events.emit("review.submitted", { cardId: item.card_id, rating });
      if (result.session && result.session.session.status !== "active") {
        events.emit("session.ended", {
          sessionId: result.session.session.session_id,
          status: result.session.session.status,
        });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not submit the review.");
    } finally {
      setBusy(false);
    }
  }

  const submitRef = useRef(submit);
  submitRef.current = submit;

  useEffect(() => {
    if (!item || !presetOptions || !revealed) {
      return;
    }
    const seconds = presetOptions.auto_advance_answer_seconds;
    if (seconds <= 0) {
      return;
    }
    const handle = window.setTimeout(() => {
      const action = presetOptions.auto_advance_answer_action;
      if (action === "answer_again") {
        void submitRef.current(1);
      } else if (action === "answer_hard") {
        void submitRef.current(2);
      } else if (action === "answer_good") {
        void submitRef.current(3);
      } else {
        setReminder("Reminder: rate this card when you are ready.");
      }
    }, seconds * 1000);
    return () => window.clearTimeout(handle);
  }, [item, presetOptions, revealed]);

  async function skip() {
    if (!item) {
      return;
    }
    setBusy(true);
    try {
      setState(await client.skipSessionItem(item.item_id));
      setRevealed(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not skip the card.");
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(action: "pause" | "resume" | "end") {
    if (!state) {
      return;
    }
    setBusy(true);
    try {
      const sessionId = state.session.session_id;
      const next =
        action === "pause"
          ? await client.pauseSession(sessionId)
          : action === "resume"
            ? await client.resumeSession(sessionId)
            : await client.endSession(sessionId, { reason: "manual" });
      setState(next);
      if (action !== "pause") {
        events.emit("session.ended", {
          sessionId,
          status: next.session.status,
        });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the session.");
    } finally {
      setBusy(false);
    }
  }

  async function quickStart() {
    setBusy(true);
    try {
      const started = await client.startSession({
        mode: "normal",
        scope: { include_new: true, include_subdecks: true },
        include_new: false,
        allow_ahead: false,
        start_ahead: false,
        ahead_horizon_days: 1,
        settings: {
          category_order: "learning_review_new",
          within_category_order: "priority_first",
          randomization_mode: "within_band",
          exploration_percent: 10,
        },
      });
      setState(started);
      events.emit("session.started", { sessionId: started.session.session_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start a session.");
    } finally {
      setBusy(false);
    }
  }

  async function requestAhead() {
    if (!state) {
      return;
    }
    setAheadBusy(true);
    setAheadError(null);
    try {
      const next = await client.addAhead(state.session.session_id, {
        horizon_days: aheadHorizon,
        target_count: aheadTarget === "" ? null : Number(aheadTarget),
      });
      setState(next);
    } catch (caught) {
      setAheadError(
        caught instanceof Error ? caught.message : "Could not add ahead cards.",
      );
    } finally {
      setAheadBusy(false);
    }
  }

  if (loading) {
    return (
      <section className={styles.panel} data-testid="review-panel">
        <p>Loading session…</p>
      </section>
    );
  }

  if (!state || !item) {
    return (
      <section className={styles.panel} data-testid="review-panel">
        <h1>Review</h1>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <p className={styles.muted}>
          {state
            ? `This session is ${state.session.status} with ${state.counts.remaining} planned cards.`
            : "There is no active session."}
        </p>
        {state?.session.status === "active" && state.session.allow_ahead ? (
          <section className={styles.ahead}>
            <h2>Review ahead</h2>
            <p className={styles.warning}>
              Reviewing early changes future intervals. Ahead reviews are real reviews and do
              not consume the normal daily allowance.
            </p>
            <div className={styles.actions}>
              <label className={styles.inline}>
                Horizon days
                <input
                  type="number"
                  min={1}
                  value={aheadHorizon}
                  onChange={(event) => setAheadHorizon(Number(event.target.value))}
                />
              </label>
              <label className={styles.inline}>
                Target (optional)
                <input
                  type="number"
                  min={0}
                  placeholder="all in horizon"
                  value={aheadTarget}
                  onChange={(event) => setAheadTarget(event.target.value)}
                />
              </label>
              <button
                className={styles.primary}
                type="button"
                onClick={() => void requestAhead()}
                disabled={aheadBusy}
              >
                {aheadBusy ? "Planning…" : "Review ahead"}
              </button>
            </div>
            {aheadError ? (
              <p className={styles.error} role="alert">
                {aheadError}
              </p>
            ) : null}
          </section>
        ) : null}
        <button className={styles.primary} type="button" onClick={quickStart} disabled={busy}>
          Start a session
        </button>
      </section>
    );
  }

  const total = state.counts.planned + state.counts.reviewed + state.counts.skipped;
  const done = state.counts.reviewed + state.counts.skipped;

  return (
    <section className={styles.panel} data-testid="review-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <div>
          <h1>Review</h1>
          <p className={styles.muted}>
            {done} / {total} done · {state.counts.remaining} remaining ·{" "}
            {STATE_LABELS[item.state] ?? `State ${item.state}`} · priority {item.priority}
          </p>
        </div>
        <div className={styles.actions}>
          {state.session.status === "active" ? (
            <button className={styles.ghost} type="button" onClick={() => void lifecycle("pause")} disabled={busy}>
              Pause
            </button>
          ) : (
            <button className={styles.ghost} type="button" onClick={() => void lifecycle("resume")} disabled={busy}>
              Resume
            </button>
          )}
          <button className={styles.ghost} type="button" onClick={() => void lifecycle("end")} disabled={busy}>
            End session
          </button>
          <button className={styles.ghost} type="button" onClick={skip} disabled={busy}>
            Skip
          </button>
          <button
            className={`${styles.ghost} ${statsOpen ? styles.statsActive : ""}`}
            type="button"
            aria-pressed={statsOpen}
            onClick={() =>
              setStatsOpen((open) => {
                persistStatsOpen(!open);
                return !open;
              })
            }
          >
            Stats
          </button>
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {reminder ? <p className={styles.warning}>{reminder}</p> : null}
      {presetOptions?.show_timer ? (
        <p className={styles.muted}>
          Time: {(elapsedMs / 1000).toFixed(1)}s
          {presetOptions.max_answer_seconds > 0
            ? ` / ${presetOptions.max_answer_seconds}s`
            : ""}
        </p>
      ) : null}

      <div className={styles.main}>
        <article className={styles.card}>
        <p className={styles.kicker}>
          {item.content.note_type} · {item.content.template}
        </p>
        <p className={styles.question}>
          {isMultipleChoice
            ? presentation?.question ?? item.content.question
            : item.content.question}
        </p>

        {isMultipleChoice ? (
          presentation ? (
            <ul className={styles.options}>
              {presentation.options.map((option) => {
                const answered = presentation.answered_at !== null;
                const selected = presentation.selected_option_id === option.option_id;
                const className = !answered
                  ? styles.option
                  : option.is_correct
                    ? styles.optionCorrect
                    : selected
                      ? styles.optionWrong
                      : styles.optionMuted;
                return (
                  <li key={option.option_id}>
                    <button
                      className={className}
                      type="button"
                      disabled={answered || busy}
                      onClick={() => void chooseOption(option.option_id)}
                    >
                      {option.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.muted}>Shuffling options…</p>
          )
        ) : null}

        {revealed ? (
          <p className={styles.answer}>
            {isMultipleChoice
              ? presentation?.is_correct
                ? "Correct"
                : "Incorrect"
              : item.content.answer}
          </p>
        ) : isMultipleChoice ? null : (
          <button className={styles.primary} type="button" onClick={() => setRevealed(true)}>
            Show answer
          </button>
        )}

        {revealed ? (
          <div className={styles.ratings}>
            {[1, 2, 3, 4].map((rating) => {
              const outcome = preview?.outcomes.find((item) => item.rating === rating);
              return (
                <button
                  key={rating}
                  className={styles.rating}
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(rating)}
                >
                  <span>{RATING_LABELS[rating]}</span>
                  <small>{outcome ? formatInterval(outcome.interval_seconds) : ""}</small>
                </button>
              );
            })}
          </div>
        ) : null}
      </article>

        {statsOpen ? (
          <aside className={styles.sidebar}>
        <h2>Preview</h2>
        {preview ? (
          <p className={styles.muted}>
            Retrievability {(preview.retrievability * 100).toFixed(1)}% · retention{" "}
            {(preview.effective_desired_retention * 100).toFixed(0)}% ({preview.retention_source})
          </p>
        ) : (
          <p className={styles.muted}>Preview unavailable.</p>
        )}
        <h2>Card history</h2>
        {history.length ? (
          <ul className={styles.history}>
            {history.map((log) => (
              <li key={log.log_id}>
                <span>{RATING_LABELS[log.rating] ?? log.rating}</span>
                <span>{new Date(log.review_time).toLocaleString()}</span>
                <span>{log.scheduled_interval_days}d</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>No previous reviews.</p>
        )}
          </aside>
        ) : null}
      </div>
    </section>
  );
}
