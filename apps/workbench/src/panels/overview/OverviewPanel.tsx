import type {
  DeckOut,
  OverviewStatsOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  getOverviewScope,
  getPreviousOverviewScope,
  restoreOverviewScope,
  subscribeOverviewScope,
  type OverviewScope,
} from "../../shell/overviewScope";
import {
  setPendingAdHocReview,
  type AdHocReviewMode,
} from "../../shell/adHocReview";
import { deckDisplayPath, displayDeckPath } from "../../shell/deckPath";
import { pauseRunningSet } from "../../shell/runningSession";
import { useServices } from "../../shell/PanelServicesContext";
import {
  describeSessionScope,
  type DeckLabelLookup,
} from "../../shell/sessionLabel";
import {
  sessionLimitRows,
  sessionModeLabel,
  sessionNote,
  sessionTargetRows,
} from "../../shell/sessionMetrics";
import { NumberInput } from "../../shell/NumberInput";
import {
  getReviewTheaterPreferences,
  subscribeReviewTheaterPreferences,
} from "../../shell/reviewTheaterPreferences";
import { StudyPresentationSurface } from "../../shell/StudyPresentationSurface";
import { useStudyPresentation } from "../../shell/studyPresentation";
import type { PanelProps } from "../../shell/types";
import { buildHeatmapWeeks } from "./heatmap";
import {
  defaultOverviewTimeRange,
  overviewAllTimeParam,
  overviewTimeRangeLabel,
  overviewTotalLabel,
  toggleOverviewTimeRange,
  type OverviewTimeRange,
} from "./overviewRange";
import styles from "./OverviewPanel.module.css";

const COUNT_ITEMS = [
  { key: "new", label: "New", className: styles.newValue },
  { key: "learn", label: "Learn", className: styles.learnValue },
  { key: "review", label: "Reviews", className: styles.reviewValue },
  { key: "due", label: "Due", className: styles.dueValue },
  { key: "total", label: "Total", className: styles.totalValue },
] as const;

function formatStudySeconds(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `${Math.round(totalSeconds)} seconds`;
  }
  return `${(totalSeconds / 60).toFixed(1)} minutes`;
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  return `${(ms / 3600000).toFixed(2)} hrs`;
}

function plural(value: number, singular: string): string {
  return `${value} ${value === 1 ? singular : `${singular}s`}`;
}

function percent(value: number, total: number): string {
  if (total <= 0) {
    return "0%";
  }
  return `${Math.round((value / total) * 100)}%`;
}

export function OverviewPanel({ instance, active }: PanelProps) {
  const { client, events } = useServices();
  const panelRef = useRef<HTMLElement | null>(null);
  const [report, setReport] = useState<OverviewStatsOut | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [scope, setScope] = useState<OverviewScope>(() => getOverviewScope());
  const [timeRange, setTimeRange] = useState<OverviewTimeRange>(() =>
    defaultOverviewTimeRange(),
  );
  const [rangePending, setRangePending] = useState(false);
  const [focusEpoch, setFocusEpoch] = useState(0);
  const [session, setSession] = useState<SessionStateOut | null>(null);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [previousScope, setPreviousScope] = useState<OverviewScope | null>(
    () => getPreviousOverviewScope(),
  );
  const [aheadHorizon, setAheadHorizon] = useState(1);
  const [aheadTarget, setAheadTarget] = useState("");
  const [aheadBusy, setAheadBusy] = useState(false);
  const [aheadError, setAheadError] = useState<string | null>(null);
  // The summary can inherit Review's Focus/Theater mode through the shell
  // handoff; it renders normally whenever it does not own that mode.
  const [presentationMode, setPresentationMode] = useStudyPresentation(
    instance.id,
    active,
  );
  const [theaterPreferences, setTheaterPreferences] = useState(
    getReviewTheaterPreferences,
  );
  const previousPresentationModeRef = useRef(presentationMode);
  useEffect(
    () =>
      subscribeReviewTheaterPreferences(() =>
        setTheaterPreferences(getReviewTheaterPreferences()),
      ),
    [],
  );

  useEffect(() => {
    return subscribeOverviewScope(() => {
      setScope(getOverviewScope());
      setPreviousScope(getPreviousOverviewScope());
      setTimeRange(defaultOverviewTimeRange());
      setRangePending(false);
      setStatus("loading");
    });
  }, []);

  const load = useCallback(async () => {
    try {
      setReport(
        await client.getOverviewStats(
          scope.deckId,
          scope.query,
          overviewAllTimeParam(timeRange),
        ),
      );
      setStatus("ready");
      setError(null);
    } catch (caught) {
      setStatus("error");
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load the overview.",
      );
    } finally {
      setRangePending(false);
    }
  }, [client, scope.deckId, scope.query, timeRange]);

  const loadSession = useCallback(async () => {
    try {
      setSession(await client.getActiveSession());
    } catch {
      // A missing session leaves the block hidden; the stats still render.
      setSession(null);
    }
  }, [client]);

  useEffect(() => {
    void load();
    void loadSession();
    void client
      .listDecks()
      .then(setDecks)
      .catch(() => setDecks([]));
    const offs = [
      // Clicking a deck, tag, or All decks row re-scopes this panel and moves
      // the pane's focus into the overview, so Space or Enter can start study
      // without an extra click. The scope store skips no-op updates, so listen
      // to the request event rather than the scope subscription.
      events.on("overview.scopeRequested", () =>
        setFocusEpoch((value) => value + 1),
      ),
      events.on("review.submitted", () => {
        void load();
        void loadSession();
      }),
      events.on("review.undone", () => {
        void load();
        void loadSession();
      }),
      events.on("session.started", () => void loadSession()),
      events.on("session.paused", () => void loadSession()),
      events.on("session.ended", () => {
        void load();
        void loadSession();
      }),
      events.on("session.deleted", () => void loadSession()),
      events.on("session.restored", () => void loadSession()),
      events.on("cards.changed", () => void load()),
      events.on("library.changed", () => void load()),
      events.on("decks.changed", () => void load()),
    ];
    return () => offs.forEach((off) => off());
  }, [client, events, load, loadSession]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const deckLabel = useCallback<DeckLabelLookup>(
    (deckId) => {
      const deck = deckById.get(deckId);
      return deck ? deckDisplayPath(deck, deckById) : null;
    },
    [deckById],
  );

  const restorePrevious = useCallback(() => {
    restoreOverviewScope();
    setPreviousScope(getPreviousOverviewScope());
  }, []);

  async function requestAhead() {
    if (!session) {
      return;
    }
    setAheadBusy(true);
    setAheadError(null);
    try {
      setSession(
        await client.addAhead(session.session.session_id, {
          horizon_days: aheadHorizon,
          target_count: aheadTarget === "" ? null : Number(aheadTarget),
        }),
      );
      events.emit("review.queueChanged", {});
    } catch (caught) {
      setAheadError(
        caught instanceof Error ? caught.message : "Could not add ahead cards.",
      );
    } finally {
      setAheadBusy(false);
    }
  }

  const showAllDecks = useCallback(() => {
    // Same request the All decks action sends: scope the window to the whole
    // collection and clear the deck/tag tree highlight.
    events.emit("overview.scopeRequested", {
      deckId: null,
      query: "",
      label: null,
    });
  }, [events]);

  function toggleTimeRange() {
    // Changing the range re-runs the load effect; the pending flag keeps the
    // action's loading state visible until the refetch settles.
    setRangePending(true);
    setTimeRange((current) => toggleOverviewTimeRange(current));
  }

  const studyNow = useCallback(
    async (mode: AdHocReviewMode) => {
      setBusy(true);
      setActionError(null);
      try {
        if (scope.query) {
          // A query/tag summary reviews ad hoc. No session is created and a
          // running set is left untouched.
          const request = {
            mode,
            label: scope.label ?? "Filter",
            scope: {
              deck_ids: [],
              include_subdecks: false,
              tag: null,
              group_id: null,
              card_ids: [],
              include_new: true,
              query: scope.query,
            },
          };
          setPendingAdHocReview(request);
          events.emit(
            "review.adHocRequested",
            presentationMode === "normal"
              ? request
              : { ...request, presentation: presentationMode },
          );
          return;
        }
        // A deck/all-decks Study Now changes the normal stream scope; a running
        // set is paused, not abandoned, and stays resumable from Session History.
        await pauseRunningSet(client, events);
        const label =
          scope.deckId && report
            ? displayDeckPath(report.title)
            : "All decks";
        events.emit(
          "review.scopeRequested",
          presentationMode === "normal"
            ? { deckId: scope.deckId, label }
            : { deckId: scope.deckId, label, presentation: presentationMode },
        );
      } catch (caught) {
        const message =
          caught instanceof Error
            ? caught.message
            : "Could not open the review.";
        setActionError(
          message.includes("empty_session") || message.includes("No cards")
            ? "No cards match this filter."
            : message,
        );
      } finally {
        setBusy(false);
      }
    },
    [client, events, presentationMode, scope, report],
  );

  // Space or Enter starts the same queue as Study Now while the pane is active
  // and focus is on the overview (or the page body). The capture-phase listener
  // keeps a visible Review pane's unscoped window listeners from also consuming
  // the key in a split layout; focused controls keep their own keys.
  const canStudyNow =
    active === true &&
    status === "ready" &&
    report !== null &&
    report.counts.total > 0 &&
    !busy;

  useEffect(() => {
    if (!canStudyNow) {
      return;
    }
    const root = panelRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.key !== " " && event.key !== "Enter") ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.defaultPrevented
      ) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      if (
        !root.contains(targetNode) &&
        targetNode !== owner.body &&
        targetNode !== owner.documentElement
      ) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      if (
        target?.closest(
          "button, input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void studyNow("standard");
    };
    win.addEventListener("keydown", onKeyDown, true);
    return () => win.removeEventListener("keydown", onKeyDown, true);
  }, [canStudyNow, studyNow]);

  // Escape closes the presentation around the summary and leaves the same
  // Overview in the normal middle pane. Dialogs, menus, and text fields keep
  // their own Escape first.
  useEffect(() => {
    if (!active || presentationMode === "normal") {
      return;
    }
    const root = panelRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    const win = owner.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.defaultPrevented
      ) {
        return;
      }
      const currentRoot = panelRef.current;
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!currentRoot || !targetNode) {
        return;
      }
      const interactionRoot =
        presentationMode === "theater"
          ? currentRoot.closest('[data-floating-window="true"]') ?? currentRoot
          : currentRoot;
      if (
        !interactionRoot.contains(targetNode) &&
        targetNode !== owner.body &&
        targetNode !== owner.documentElement
      ) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      if (
        target?.closest(
          "[contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      event.preventDefault();
      setPresentationMode("normal");
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [active, presentationMode, setPresentationMode]);

  // Leaving Focus/Theater can orphan focus on the floating window's close
  // button; put it back on the Overview so its keys keep working.
  useEffect(() => {
    const previous = previousPresentationModeRef.current;
    previousPresentationModeRef.current = presentationMode;
    if (
      previous === "normal" ||
      presentationMode !== "normal" ||
      !active
    ) {
      return;
    }
    const root = panelRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    const focused = owner.activeElement;
    if (!(focused instanceof Node) || !root.contains(focused)) {
      root.focus({ preventScroll: true });
    }
  }, [active, presentationMode]);

  // Clicking a sidebar row leaves focus on that row even though the shell made
  // this pane active, so Space would keep activating the row. Put focus on the
  // overview once it is ready, unless it is already inside the pane (a focused
  // Add/Study Now button keeps its native key).
  useEffect(() => {
    if (!active || status !== "ready") {
      return;
    }
    const root = panelRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    // Never pull focus out of an open modal or a field someone is typing in.
    if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
      return;
    }
    const focused = owner.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (focused instanceof Node && root.contains(focused)) {
      return;
    }
    root.focus({ preventScroll: true });
  }, [active, status, focusEpoch]);

  const weeks = useMemo(() => {
    if (!report) {
      return [];
    }
    return buildHeatmapWeeks(
      report.heatmap.days,
      report.today,
      report.heatmap.max_count,
    );
  }, [report]);

  const renderSurface = (body: ReactNode, style?: CSSProperties) => (
    <StudyPresentationSurface
      mode={presentationMode}
      preferences={theaterPreferences}
      rootRef={panelRef}
      className={`${styles.panel} ${
        presentationMode === "normal" ? "" : styles.presented
      }`}
      testId="overview-panel"
      ariaLabel={instance.title}
      tabIndex={-1}
      sectionProps={{ style }}
      theaterTitle="Review summary"
      theaterAriaLabel="Review summary theater window"
      theaterCloseLabel="Close review summary"
      theaterResizeLabel="Resize review summary"
      theaterTestId="overview-theater-window"
      onExit={() => setPresentationMode("normal")}
    >
      {body}
    </StudyPresentationSurface>
  );

  if (status === "loading") {
    return renderSurface(<p className={styles.hint}>Loading overview…</p>);
  }
  if (status === "error" || report === null) {
    return renderSurface(
      <>
        <p className={styles.error}>{error ?? "Overview unavailable."}</p>
        {previousScope ? (
          <button
            type="button"
            className={styles.scopeButton}
            data-testid="overview-back"
            onClick={restorePrevious}
          >
            ← Back
          </button>
        ) : scope.deckId || scope.query ? (
          <button
            type="button"
            className={styles.scopeButton}
            onClick={showAllDecks}
          >
            ← All Decks
          </button>
        ) : null}
      </>,
    );
  }

  const heatmap = report.heatmap;
  const counts = report.counts;
  const sessionLimits = session ? sessionLimitRows(session.session) : [];
  const sessionTargets = session ? sessionTargetRows(session.session) : [];
  const sessionNoteText = session ? sessionNote(session.session) : null;
  const sessionScopeLabel = session
    ? describeSessionScope(session.session.scope, deckLabel)
    : "";
  const summarySections = [
    {
      key: "workload",
      rows: [
        { key: "new", label: "New", value: counts.new, className: styles.newValue },
        {
          key: "learning",
          label: "Learning",
          value: counts.learn,
          className: styles.learnValue,
        },
        {
          key: "review",
          label: "Review",
          value: counts.review,
          className: styles.reviewValue,
        },
      ],
    },
    {
      key: "maturity",
      rows: [
        {
          key: "mature",
          label: "Mature",
          value: counts.mature,
          className: styles.reviewValue,
        },
        {
          key: "young",
          label: "Young",
          value: counts.young,
          className: styles.reviewValue,
        },
      ],
    },
    {
      key: "history",
      rows: [
        {
          key: "learned",
          label: "Learned",
          value: counts.cards - counts.new,
          className: styles.reviewValue,
        },
        {
          key: "unseen",
          label: "Unseen",
          value: counts.new,
          className: styles.newValue,
        },
      ],
    },
  ];
  const monthLabels = weeks
    .map((week, index) => ({ index, label: week.monthLabel }))
    .filter(
      (entry): entry is { index: number; label: string } =>
        entry.label !== null,
    );
  // 53 week columns of 11px plus 2px gaps, then the cards' padding and border.
  const calendarWidth = weeks.length * 13 - 2;
  const panelStyle = {
    "--overview-width": `${calendarWidth + 38}px`,
  } as CSSProperties;

  return renderSurface(
    <>
      <div className={styles.panelHeader}>
        <div className={styles.headerLeft}>
          <p className={styles.eyebrow}>{instance.title}</p>
          {previousScope ? (
            <button
              type="button"
              className={styles.scopeButton}
              data-testid="overview-back"
              onClick={restorePrevious}
            >
              ← Back
            </button>
          ) : scope.deckId || scope.query ? (
            <button
              type="button"
              className={styles.scopeButton}
              onClick={showAllDecks}
            >
              ← All Decks
            </button>
          ) : null}
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.addButton}
            title="Add note"
            data-testid="overview-add"
            onClick={() =>
              events.emit("note.addRequested", {
                deckId: scope.deckId ?? report.deck_id ?? null,
              })
            }
          >
            Add
          </button>
          <button
            type="button"
            className={styles.studyButton}
            onClick={() => void studyNow("standard")}
            disabled={busy || counts.total === 0}
          >
            {busy ? "Starting…" : "Study Now"}
          </button>
          {scope.query ? (
            <>
              <button
                type="button"
                className={styles.studyButton}
                title="All new cards, all learning not reviewed today, and all due reviews"
                onClick={() => void studyNow("forced")}
                disabled={busy || counts.total === 0}
              >
                Forced
              </button>
              <button
                type="button"
                className={styles.studyButton}
                title="Practice every card in this scope; only the first grade today changes the schedule"
                onClick={() => void studyNow("cram")}
                disabled={busy || counts.total === 0}
              >
                Cram
              </button>
            </>
          ) : null}
        </div>
      </div>

      {session ? (
        <section
          className={styles.sessionCard}
          aria-label="Current session"
          data-testid="overview-session"
        >
          <div className={styles.sessionHeader}>
            <div>
              <p className={styles.sessionEyebrow}>
                {sessionModeLabel(session.session.mode)} ·{" "}
                {session.session.status === "paused" ? "Paused" : "Active"}
              </p>
              <h2 className={styles.sessionTitle} title={sessionScopeLabel}>
                {sessionScopeLabel}
              </h2>
            </div>
            <button
              type="button"
              className={styles.studyButton}
              onClick={() =>
                events.emit(
                  "review.focusRequested",
                  presentationMode === "normal"
                    ? {}
                    : { presentation: presentationMode },
                )
              }
            >
              Open review
            </button>
          </div>

          <div className={styles.sessionRows}>
            <span>
              Remaining: <strong>{session.counts.remaining}</strong>
            </span>
            <span>
              Reviewed: <strong>{session.counts.reviewed}</strong>
            </span>
            <span>
              Planned: <strong>{session.counts.planned}</strong>
            </span>
            {session.counts.skipped > 0 ? (
              <span>
                Dropped: <strong>{session.counts.skipped}</strong>
              </span>
            ) : null}
          </div>

          {sessionLimits.length > 0 || sessionTargets.length > 0 ? (
            <div className={styles.sessionRows}>
              {[...sessionLimits, ...sessionTargets].map((row) => (
                <span key={row.key}>
                  {row.label}: <strong>{row.value}</strong>
                </span>
              ))}
            </div>
          ) : null}

          {sessionNoteText ? (
            <p className={styles.sessionNote}>{sessionNoteText}</p>
          ) : null}

          {session.session.status === "active" &&
          session.session.allow_ahead ? (
            <div className={styles.aheadForm}>
              <span className={styles.aheadTitle}>Review ahead</span>
              <label className={styles.aheadField}>
                Horizon days
                <NumberInput
                  min={1}
                  value={aheadHorizon}
                  fallback={1}
                  onChange={setAheadHorizon}
                />
              </label>
              <label className={styles.aheadField}>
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
                type="button"
                className={styles.studyButton}
                onClick={() => void requestAhead()}
                disabled={aheadBusy}
              >
                {aheadBusy ? "Planning…" : "Review ahead"}
              </button>
              {aheadError ? (
                <p className={styles.error} role="alert">
                  {aheadError}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <section
        className={styles.summaryCard}
        aria-label="Full deck summary"
        data-testid="overview-summary"
      >
        <div className={styles.summaryBody}>
          <h1 className={styles.summaryTitle}>
            {displayDeckPath(scope.label ?? report.title)}
          </h1>
          {summarySections.map((section) => (
            <div key={section.key} className={styles.summarySection}>
              {section.rows.map((row) => (
                <div key={row.key} className={styles.summaryRow}>
                  <span className={styles.summaryLabel}>{row.label}:</span>
                  <strong className={`${styles.summaryValue} ${row.className}`}>
                    {row.value}
                  </strong>
                  <span className={styles.summaryPercent}>
                    {percent(row.value, counts.cards)}
                  </span>
                </div>
              ))}
            </div>
          ))}
          <div className={`${styles.summarySection} ${styles.summaryTotalSection}`}>
            <div className={`${styles.summaryRow} ${styles.summaryTotalRow}`}>
              <span className={styles.summaryLabel}>Total:</span>
              <strong className={styles.summaryValue}>{counts.cards}</strong>
              <span className={styles.summaryPercent}>
                {percent(counts.cards, counts.cards)}
              </span>
            </div>
          </div>
          <div className={styles.summarySection}>
            <div className={styles.summaryTiming}>
              <span className={styles.summaryLabel}>Done in:</span>
              <span className={styles.summaryValue}>
                {report.done_in_days === null
                  ? "—"
                  : report.done_in_days === 0
                    ? "Now"
                    : plural(report.done_in_days, "day")}
              </span>
              <span className={styles.summaryLabel}>on:</span>
              <span className={styles.summaryValue}>
                {report.done_on ?? "—"}
              </span>
            </div>
          </div>
          {actionError ? (
            <p className={styles.error} role="alert">
              {actionError}
            </p>
          ) : null}
        </div>
      </section>

      <section
        className={styles.studyCard}
        aria-label="Study statistics"
        data-testid="overview-study-stats"
      >
        <p className={styles.studiedLine}>
          Studied <strong>{report.studied_cards}</strong>{" "}
          {report.studied_cards === 1 ? "card" : "cards"} in{" "}
          <strong>{formatStudySeconds(report.studied_time_ms / 1000)}</strong>{" "}
          today ({Math.round(report.seconds_per_card)}s/card)
        </p>
        <div className={styles.average}>
          <span>Average:</span>
          <strong>{report.cards_per_minute.toFixed(1)} cards/minute</strong>
        </div>
        <p className={styles.minutesMore}>
          {plural(report.minutes_remaining, "minute")} more
        </p>

        <div className={styles.countsRow}>
          {COUNT_ITEMS.map((item) => (
            <span key={item.key} className={styles.countItem}>
              <span className={styles.countLabel}>{item.label}:</span>{" "}
              <strong className={item.className}>
                {report.counts[item.key]}
              </strong>
            </span>
          ))}
        </div>

        <div className={styles.timeRow}>
          <div className={styles.timeItem}>
            <span className={styles.timeLabel}>
              {overviewTotalLabel(timeRange)}
            </span>
            <strong className={styles.timeValue}>
              {formatDuration(report.total_time_ms)}
            </strong>
            <button
              type="button"
              className={styles.rangeButton}
              onClick={toggleTimeRange}
              disabled={rangePending}
              data-testid="overview-all-time"
            >
              {overviewTimeRangeLabel(timeRange, rangePending)}
            </button>
          </div>
          <div className={styles.timeItem}>
            <span className={styles.timeLabel}>Past Week</span>
            <strong className={styles.timeValue}>
              {formatDuration(report.past_week_time_ms)}
            </strong>
          </div>
        </div>
      </section>

      <section
        className={styles.heatmapCard}
        aria-label="Review heatmap"
        data-testid="overview-heatmap"
      >
        <div className={styles.heatmapHeader}>
          <h2 className={styles.heatmapTitle}>Past 12 months</h2>
          <span className={styles.heatmapTotal}>
            {plural(heatmap.active_days, "active day")}
          </span>
        </div>
        <div className={styles.heatmapScroll}>
          <div
            className={styles.monthRow}
            style={{ width: weeks.length * 13 - 2 }}
            aria-hidden="true"
          >
            {monthLabels.map((entry) => (
              <span
                key={entry.index}
                className={styles.monthLabel}
                style={{ left: entry.index * 13 }}
              >
                {entry.label}
              </span>
            ))}
          </div>
          <div className={styles.weeks}>
            {weeks.map((week) => (
              <div key={week.key} className={styles.week}>
                {week.cells.map((cell, index) =>
                  cell ? (
                    <span
                      key={cell.day}
                      className={`${styles.cell} ${
                        styles[`level${cell.level}`]
                      }`}
                      title={`${cell.day}: ${plural(cell.count, "review")}`}
                      data-level={cell.level}
                      data-day={cell.day}
                    />
                  ) : (
                    <span key={`blank-${index}`} className={styles.blank} />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
        <dl className={styles.heatmapSummary}>
          <div className={styles.summaryItem}>
            <dt>Daily average:</dt>
            <dd>
              {plural(heatmap.daily_average, "card")}
            </dd>
          </div>
          <div className={styles.summaryItem}>
            <dt>Days learned:</dt>
            <dd>{heatmap.days_learned_percent}%</dd>
          </div>
          <div className={styles.summaryItem}>
            <dt>Longest streak:</dt>
            <dd>{plural(heatmap.longest_streak, "day")}</dd>
          </div>
          <div className={styles.summaryItem}>
            <dt>Current streak:</dt>
            <dd>{plural(heatmap.current_streak, "day")}</dd>
          </div>
        </dl>
      </section>
    </>,
    panelStyle,
  );
}
