import type {
  CardRetentionOut,
  NoteOut,
  PresetOptionsOut,
  PresentationOut,
  PreviewOut,
  PriorityLabelOut,
  ReviewLogOut,
  SessionItemOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { scopedCss } from "../../noteTypes/scopedCss";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import { CardActionsMenu } from "./CardActionsMenu";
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
const FLAG_LABELS = [
  "",
  "Red",
  "Orange",
  "Green",
  "Blue",
  "Pink",
  "Turquoise",
  "Purple",
] as const;
const RATING_LABELS: Record<number, string> = {
  1: "Again",
  2: "Hard",
  3: "Good",
  4: "Easy",
};

interface CardInfoData {
  item: SessionItemOut;
  note: NoteOut | null;
  preview: PreviewOut | null;
  history: ReviewLogOut[];
  flag: number;
  buriedUntil: string | null;
  suspended: boolean;
}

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

function formatDue(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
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
  // Keyed by session/card so React StrictMode's double effect run reuses the
  // first request instead of leaving the card stuck on "Shuffling options…".
  const servedPresentationRef = useRef<{
    key: string | null;
    promise: Promise<PresentationOut>;
  } | null>(null);
  const [flag, setFlag] = useState(0);
  const [buriedUntil, setBuriedUntil] = useState<string | null>(null);
  const [cardSuspended, setCardSuspended] = useState(false);
  const [note, setNote] = useState<NoteOut | null>(null);
  const [priority, setPriority] = useState(3);
  const [priorityLabels, setPriorityLabels] = useState<PriorityLabelOut[]>([
    { priority: 1, label: "Very low" },
    { priority: 2, label: "Low" },
    { priority: 3, label: "Normal" },
    { priority: 4, label: "High" },
    { priority: 5, label: "Very high" },
  ]);
  const [retentionOptions, setRetentionOptions] = useState<number[]>([
    0.8, 0.85, 0.9, 0.95, 0.97,
  ]);
  const [cardRetention, setCardRetention] = useState<CardRetentionOut | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [cardInfo, setCardInfo] = useState<CardInfoData | null>(null);
  const activeCardIdRef = useRef<string | null>(null);
  const previousCardIdRef = useRef<string | null>(null);
  const cardActionVersionRef = useRef(0);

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
  const noteId = item?.content.note_id ?? null;
  const isMultipleChoice = item?.content.note_type === "multiple_choice";
  const cardCss = useMemo(
    () => scopedCss(item?.content.css ?? "", `.${styles.cardScope}`),
    [item?.content.css],
  );
  const displayKey = state ? `${state.session.session_id}:${cardId}` : cardId;
  const shownKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cardId) {
      setRevealed(false);
      setPresentation(null);
      setPreview(null);
      setHistory([]);
      setFlag(0);
      setBuriedUntil(null);
      setCardSuspended(false);
      setNote(null);
      setPriority(3);
      setCardRetention(null);
      servedPresentationRef.current = null;
      shownKeyRef.current = null;
      shownAtRef.current = 0;
      frozenMsRef.current = null;
      setElapsedMs(0);
      setReminder(null);
      return;
    }
    if (shownKeyRef.current !== displayKey) {
      previousCardIdRef.current = activeCardIdRef.current;
      activeCardIdRef.current = cardId;
      shownKeyRef.current = displayKey;
      setRevealed(false);
      setPresentation(null);
      setFlag(0);
      setBuriedUntil(null);
      setCardSuspended(false);
      setNote(null);
      setPriority(3);
      setCardRetention(null);
      shownAtRef.current = Date.now();
      frozenMsRef.current = null;
      setElapsedMs(0);
      setReminder(null);
    }
    let mounted = true;
    if (isMultipleChoice && state) {
      let served = servedPresentationRef.current;
      if (served?.key !== displayKey) {
        served = {
          key: displayKey,
          promise: client.servePresentation({
            card_id: cardId,
            session_id: state.session.session_id,
          }),
        };
        servedPresentationRef.current = served;
      }
      served.promise
        .then((result) => {
          if (mounted) {
            // A re-run of this effect must not replace an already answered
            // presentation with the unanswered one that was served first.
            setPresentation((current) =>
              current !== null &&
              current.card_id === result.card_id &&
              current.answered_at !== null
                ? current
                : result,
            );
          }
        })
        .catch((caught: unknown) => {
          if (servedPresentationRef.current?.key === displayKey) {
            servedPresentationRef.current = null;
          }
          if (mounted) {
            setError(
              caught instanceof Error ? caught.message : "Could not serve the card.",
            );
          }
        });
    } else {
      servedPresentationRef.current = null;
    }
    const actionVersion = cardActionVersionRef.current;
    Promise.all([
      client.previewReview(cardId),
      client.getCardHistory(cardId, 5),
      client.getCardFlag(cardId),
      client.getCardBurial(cardId),
      client.getCardSuspension(cardId),
      client.getCardPriority(cardId),
      client.getCardRetention(cardId),
    ])
      .then(
        ([
          previewResult,
          historyResult,
          flagResult,
          burialResult,
          suspensionResult,
          priorityResult,
          retentionResult,
        ]) => {
          if (mounted) {
            setPreview(previewResult);
            setHistory(historyResult);
            // A card action may have run while these reads were in flight; its
            // newer value must win over the snapshot fetched before it.
            if (cardActionVersionRef.current === actionVersion) {
              setFlag(flagResult.flag);
              setBuriedUntil(
                burialResult.buried ? burialResult.until_day ?? null : null,
              );
              setCardSuspended(suspensionResult.suspended);
              setPriority(priorityResult.priority);
              setCardRetention(retentionResult);
            }
          }
        },
      )
      .catch(() => {
        if (mounted) {
          setPreview(null);
          setHistory([]);
        }
      });
    if (noteId) {
      client
        .getNote(noteId)
        .then((result) => {
          if (mounted) {
            setNote(result);
          }
        })
        .catch(() => {
          if (mounted) {
            setNote(null);
          }
        });
    }
    return () => {
      mounted = false;
    };
  }, [cardId, client, displayKey, isMultipleChoice, noteId, state]);

  const presetId = item?.preset_id ?? null;

  useEffect(() => {
    let active = true;
    const load = () => {
      void client
        .listPriorityLabels()
        .then((labels) => {
          if (active && labels.length) {
            setPriorityLabels(labels);
          }
        })
        .catch(() => {
          // Keep the built-in labels when the request fails.
        });
      void client
        .getSettings()
        .then((settings) => {
          if (active) {
            setRetentionOptions(settings.retention_options);
          }
        })
        .catch(() => {
          // Keep the default retention choices.
        });
    };
    load();
    const off = events.on("settings.changed", load);
    return () => {
      active = false;
      off();
    };
  }, [client, events]);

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

  // Space or Enter reveals the answer from the question side, matching the
  // Show answer button. Typing targets and focused buttons keep their keys.
  useEffect(() => {
    if (!item || revealed || isMultipleChoice) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== " " && event.key !== "Enter") {
        return;
      }
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      event.preventDefault();
      setRevealed(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, revealed, isMultipleChoice]);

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

  async function refreshCardOptions(targetCardId: string) {
    try {
      const [flagResult, burialResult, suspensionResult, priorityResult, retentionResult] =
        await Promise.all([
          client.getCardFlag(targetCardId),
          client.getCardBurial(targetCardId),
          client.getCardSuspension(targetCardId),
          client.getCardPriority(targetCardId),
          client.getCardRetention(targetCardId),
        ]);
      if (activeCardIdRef.current !== targetCardId) {
        return;
      }
      setFlag(flagResult.flag);
      setBuriedUntil(burialResult.buried ? burialResult.until_day ?? null : null);
      setCardSuspended(suspensionResult.suspended);
      setPriority(priorityResult.priority);
      setCardRetention(retentionResult);
    } catch {
      // Keep the values already shown; the next card load retries.
    }
  }

  async function applyAction(
    action: () => Promise<unknown>,
    options: { skipCurrent?: boolean; skipNote?: boolean } = {},
  ) {
    if (!state) {
      return;
    }
    setActionBusy(true);
    cardActionVersionRef.current += 1;
    setError(null);
    try {
      await action();
      if (options.skipNote && noteId) {
        const targets = state.items.filter(
          (entry) =>
            entry.status === "planned" &&
            entry.content.note_id === noteId,
        );
        let next = state;
        for (const target of targets) {
          next = await client.skipSessionItem(target.item_id);
        }
        setState(next);
        setRevealed(false);
      } else if (options.skipCurrent && item) {
        setState(await client.skipSessionItem(item.item_id));
        setRevealed(false);
      } else if (cardId) {
        void refreshCardOptions(cardId);
      }
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not apply the action.");
    } finally {
      setActionBusy(false);
    }
  }

  async function setCardFlagValue(value: number) {
    if (!cardId) {
      return;
    }
    await applyAction(async () => {
      const updated = await client.setCardFlag(cardId, { flag: value });
      setFlag(updated.flag);
    });
  }

  async function setCardPriorityValue(value: number) {
    if (!cardId) {
      return;
    }
    await applyAction(async () => {
      const updated = await client.setCardPriority(cardId, { priority: value });
      setPriority(updated.priority);
    });
  }

  async function setCardRetentionValue(value: number | null) {
    if (!cardId) {
      return;
    }
    await applyAction(async () => {
      const updated = await client.setCardRetention(cardId, { retention: value });
      setCardRetention(updated);
    });
  }

  async function toggleSuspendCard() {
    if (!cardId) {
      return;
    }
    const nextSuspended = !cardSuspended;
    await applyAction(
      async () => {
        if (nextSuspended) {
          await client.suspendCard(cardId);
        } else {
          await client.unsuspendCard(cardId);
        }
        setCardSuspended(nextSuspended);
      },
      { skipCurrent: nextSuspended },
    );
  }

  async function toggleSuspendNote() {
    if (!note) {
      return false;
    }
    const nextSuspended = !cardSuspended;
    await applyAction(
      async () => {
        if (nextSuspended) {
          await client.suspendNote(note.note_id);
        } else {
          await client.unsuspendNote(note.note_id);
        }
        setCardSuspended(nextSuspended);
      },
      { skipNote: nextSuspended },
    );
    return nextSuspended;
  }

  async function toggleMarked() {
    if (!note) {
      return;
    }
    await applyAction(async () => {
      const result = await client.setNoteMarked(note.note_id, {
        marked: !note.tags.includes("marked"),
      });
      setNote((current) =>
        current ? { ...current, tags: result.tags } : current,
      );
    });
  }

  async function createCopy() {
    if (!note || actionBusy) {
      return;
    }
    setActionBusy(true);
    setError(null);
    try {
      const created = await client.createNote({
        note_type: note.note_type,
        deck_id: note.deck_id,
        fields: { ...note.fields },
        options: note.options.map((option) => ({
          option_id: option.option_id,
          text: option.text,
          is_correct: option.is_correct,
        })),
        tags: [...note.tags],
        priority: note.cards[0]?.priority ?? 3,
      });
      events.emit("cards.changed", {});
      events.emit("note.editRequested", { noteId: created.note_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy the note.");
    } finally {
      setActionBusy(false);
    }
  }

  function showCurrentCardInfo() {
    if (!item) {
      return;
    }
    setCardInfo({
      item,
      note,
      preview,
      history,
      flag,
      buriedUntil,
      suspended: cardSuspended,
    });
  }

  async function showPreviousCardInfo() {
    const previousId = previousCardIdRef.current;
    const previousItem = state?.items.find((entry) => entry.card_id === previousId);
    if (!previousItem) {
      return;
    }
    setActionBusy(true);
    try {
      const [previewResult, historyResult, flagResult, burialResult, suspensionResult, noteResult] =
        await Promise.all([
          client.previewReview(previousItem.card_id),
          client.getCardHistory(previousItem.card_id, 5),
          client.getCardFlag(previousItem.card_id),
          client.getCardBurial(previousItem.card_id),
          client.getCardSuspension(previousItem.card_id),
          client.getNote(previousItem.content.note_id).catch(() => null),
        ]);
      setCardInfo({
        item: previousItem,
        note: noteResult,
        preview: previewResult,
        history: historyResult,
        flag: flagResult.flag,
        buriedUntil: burialResult.buried ? burialResult.until_day ?? null : null,
        suspended: suspensionResult.suspended,
      });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load the previous card.",
      );
    } finally {
      setActionBusy(false);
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
      <section
        className={styles.panel}
        data-testid="review-panel"
        aria-label={instance.title}
      >
        <header className={styles.header}>
          <div>
            <h1>Review</h1>
            <p className={styles.muted}>
              {state
                ? `This session is ${state.session.status} with ${state.counts.remaining} planned cards.`
                : "There is no active session."}
            </p>
          </div>
        </header>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.main}>
          <article className={styles.card}>
            <div className={styles.cardBody}>
              {state?.session.status === "active" && state.session.allow_ahead ? (
                <section className={styles.ahead}>
                  <h2>Review ahead</h2>
                  <p className={styles.warning}>
                    Reviewing early changes future intervals. Ahead reviews are real reviews
                    and do not consume the normal daily allowance.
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
              <div className={styles.emptyBody}>
                <p className={styles.muted}>
                  {state
                    ? "Start a new session when you are ready."
                    : "Start a session to review the cards that are due today."}
                </p>
              </div>
            </div>
            {/* Same bottom bar as the front of a card: the primary action is
                centered on the card's lower edge. */}
            <div className={styles.cardFooter}>
              <span className={styles.footerSpacer} aria-hidden="true" />
              <button
                className={`${styles.primary} ${styles.showAnswer}`}
                type="button"
                onClick={quickStart}
                disabled={busy}
              >
                {busy ? "Starting…" : "Start a session"}
              </button>
              <span className={styles.footerSpacer} aria-hidden="true" />
            </div>
          </article>
        </div>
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
            {STATE_LABELS[item.state] ?? `State ${item.state}`} · priority {priority}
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
        <article className={`${styles.card} card ${styles.cardScope}`}>
        <style>{cardCss}</style>
        <div className={styles.cardBody}>
        <p className={styles.kicker}>
          {flag ? (
            <span
              className={`${styles.flagBadge} ${styles[`flag${flag}`]}`}
              title={`Flagged: ${FLAG_LABELS[flag]}`}
            />
          ) : null}
          {item.content.note_type} · {item.content.template}
          {buriedUntil ? ` · buried until ${buriedUntil}` : ""}
          {cardSuspended ? " · suspended" : ""}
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
        ) : null}
        </div>

        {/* The answer buttons sit on the bottom edge of the card: Show answer
            closes the question side, the four ratings close the answer side. */}
        <div className={styles.cardFooter}>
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
        ) : isMultipleChoice ? (
          <p className={styles.muted}>
            Choose an option, then rate the card.
          </p>
        ) : (
          <>
            <span className={styles.footerSpacer} aria-hidden="true" />
            <button
              className={`${styles.primary} ${styles.showAnswer}`}
              type="button"
              onClick={() => setRevealed(true)}
            >
              Show answer
            </button>
          </>
        )}

        <span
          className={revealed ? styles.footerMenu : styles.footerMenuWide}
        >
        <CardActionsMenu
          cardState={item.state}
          flag={flag}
          buried={buriedUntil !== null}
          suspended={cardSuspended}
          noteSuspended={cardSuspended}
          marked={note?.tags.includes("marked") ?? false}
          priority={priority}
          priorityLabels={priorityLabels}
          retention={cardRetention}
          retentionOptions={retentionOptions}
          busy={busy || actionBusy}
          onFlag={(value) => void setCardFlagValue(value)}
          onBuryCard={() => {
            if (cardId) {
              void applyAction(() => client.buryCard(cardId), { skipCurrent: true });
            }
          }}
          onResetCard={() => {
            if (cardId) {
              void applyAction(() => client.resetCard(cardId), { skipCurrent: true });
            }
          }}
          onDeleteCard={() => {
            if (cardId) {
              void applyAction(
                async () => {
                  await client.deleteCard(cardId);
                  if (noteId) {
                    // The last card takes its note with it; tell the panels
                    // that show notes so they drop it.
                    try {
                      await client.getNote(noteId);
                    } catch {
                      events.emit("note.deleted", { noteId });
                    }
                  }
                },
                { skipCurrent: true },
              );
            }
          }}
          onSetDueDate={(body) => {
            if (cardId) {
              void applyAction(() => client.setCardDueDate(cardId, body), {
                skipCurrent: true,
              });
            }
          }}
          onToggleSuspend={() => void toggleSuspendCard()}
          onCardInfo={showCurrentCardInfo}
          onPreviousCardInfo={
            previousCardIdRef.current &&
            state.items.some((entry) => entry.card_id === previousCardIdRef.current)
              ? () => void showPreviousCardInfo()
              : null
          }
          onEdit={() => {
            if (noteId) {
              events.emit("note.editRequested", { noteId });
            }
          }}
          onToggleMarked={() => void toggleMarked()}
          onBuryNote={() => {
            if (noteId) {
              void applyAction(() => client.buryNote(noteId), { skipNote: true });
            }
          }}
          onToggleNoteSuspended={() => void toggleSuspendNote()}
          onCreateCopy={() => void createCopy()}
          onPriority={(value) => void setCardPriorityValue(value)}
          onRetention={(value) => void setCardRetentionValue(value)}
          onDeleteNote={() => {
            if (noteId) {
              void applyAction(
                async () => {
                  await client.deleteNote(noteId);
                  events.emit("note.deleted", { noteId });
                },
                { skipNote: true },
              );
            }
          }}
        />
        </span>
        </div>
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

      {cardInfo ? (
        <div className={styles.dialogBackdrop} role="presentation" onClick={() => setCardInfo(null)}>
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Card info"
            onClick={(event) => event.stopPropagation()}
          >
            <header className={styles.dialogHeader}>
              <h2>Card info</h2>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => setCardInfo(null)}
              >
                Close
              </button>
            </header>
            <dl className={styles.infoGrid}>
              <dt>Note type</dt>
              <dd>{cardInfo.item.content.note_type}</dd>
              <dt>Template</dt>
              <dd>{cardInfo.item.content.template}</dd>
              <dt>State</dt>
              <dd>
                {STATE_LABELS[cardInfo.item.state] ?? `State ${cardInfo.item.state}`}
              </dd>
              <dt>Due</dt>
              <dd>{formatDue(cardInfo.item.due)}</dd>
              <dt>Original due</dt>
              <dd>{formatDue(cardInfo.item.original_due)}</dd>
              <dt>Priority</dt>
              <dd>{cardInfo.item.priority}</dd>
              <dt>Reviews / lapses</dt>
              <dd>
                {cardInfo.item.reps} / {cardInfo.item.lapses}
              </dd>
              <dt>Stability</dt>
              <dd>{cardInfo.item.stability?.toFixed(2) ?? "—"}</dd>
              <dt>Difficulty</dt>
              <dd>{cardInfo.item.difficulty?.toFixed(2) ?? "—"}</dd>
              <dt>Retrievability</dt>
              <dd>
                {cardInfo.preview
                  ? `${(cardInfo.preview.retrievability * 100).toFixed(1)}%`
                  : "—"}
              </dd>
              <dt>Desired retention</dt>
              <dd>
                {cardInfo.preview
                  ? `${(cardInfo.preview.effective_desired_retention * 100).toFixed(0)}% (${cardInfo.preview.retention_source})`
                  : "—"}
              </dd>
              <dt>Flag</dt>
              <dd>{cardInfo.flag ? FLAG_LABELS[cardInfo.flag] : "None"}</dd>
              <dt>Buried</dt>
              <dd>{cardInfo.buriedUntil ?? "No"}</dd>
              <dt>Suspended</dt>
              <dd>{cardInfo.suspended ? "Yes" : "No"}</dd>
              <dt>Tags</dt>
              <dd>{cardInfo.note?.tags.length ? cardInfo.note.tags.join(", ") : "—"}</dd>
            </dl>
            {cardInfo.note ? (
              <section className={styles.infoFields}>
                <h3>Fields</h3>
                <dl className={styles.infoGrid}>
                  {Object.entries(cardInfo.note.fields).map(([name, value]) => (
                    <div key={name} className={styles.infoField}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
            <section className={styles.infoFields}>
              <h3>Recent reviews</h3>
              {cardInfo.history.length ? (
                <ul className={styles.history}>
                  {cardInfo.history.map((log) => (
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
            </section>
          </div>
        </div>
      ) : null}
    </section>
  );
}
