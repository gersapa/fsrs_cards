/**
 * Floating Quick Find during repetitions (ADR 0248).
 *
 * The window is shell-owned: it searches with the same path as Quick Search,
 * previews a card read-only, and can grade that card without leaving Review.
 * The grade is a sessionless real review when the backend would serve the card
 * normally, otherwise Cram; the card on screen is never the grading target.
 *
 * Closing restores the reviewer's exact place. A graded result joins the
 * Review trail through the shell, so ArrowLeft/ArrowRight can revisit it.
 */

import {
  FsrsCardsApiError,
  type CardOut,
  type NoteOut,
  type PresentationOut,
  type ReviewStreamItemOut,
  type SessionCardContentOut,
} from "@fsrs-cards/api-client";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { adHocCardScope } from "../adHocReview";
import { FloatingWindow } from "../FloatingWindow";
import { getMatchCase, subscribeMatchCase } from "../matchCase";
import { appendReviewTrail, getReviewTrailSnapshot } from "../reviewTrailStore";
import { fromStreamItem, type ReviewCardView } from "../reviewCard";
import { getReviewLiveCard } from "../reviewLiveCard";
import type { PanelServices } from "../types";
import {
  getSearchPrefs,
  subscribeSearchPrefs,
  type SearchPrefs,
} from "../searchPreferences";
import { SearchFields } from "../SearchFields";
import type { QuickResult } from "../quickSearch/quickSearchResults";
import {
  buildQuickFindTrailEntry,
  decideQuickFindGrade,
  isDailyLimitError,
  isRecognitionMultipleChoice,
  type QuickFindGradeDecision,
  type QuickFindGradeMode,
  type QuickFindBlockedReason,
} from "./quickFindGrade";
import { QuickFindCard } from "./QuickFindCard";
import { useQuickFindSearch } from "./useQuickFindSearch";
import styles from "./QuickFind.module.css";

export interface QuickFindHandle {
  focusSearch(): void;
}

export interface QuickFindWindowProps {
  services: PanelServices;
  /** An element in the owning document; the overlay portals into its body. */
  container: Element | null;
  targetReviewPanelId: string | null;
  onClose: () => void;
}

interface QuickFindAvailability {
  decision: QuickFindGradeDecision;
  /** The review-ready item, when one exists; also the trail snapshot source. */
  cramItem: ReviewStreamItemOut | null;
  suspended: boolean;
  buried: boolean;
}

type PreviewState =
  | { status: "idle" }
  | { status: "loading"; resultId: string }
  | {
      status: "card";
      resultId: string;
      cardId: string;
      content: SessionCardContentOut;
      note: NoteOut | null;
    }
  | { status: "chooser"; resultId: string; note: NoteOut; cards: CardOut[] }
  | { status: "unavailable"; resultId: string; message: string };

const RATINGS: readonly { rating: number; label: string }[] = [
  { rating: 1, label: "Again" },
  { rating: 2, label: "Hard" },
  { rating: 3, label: "Good" },
  { rating: 4, label: "Easy" },
];

function blockedMessage(
  reason: QuickFindBlockedReason | undefined,
  status: { suspended: boolean; buried: boolean } = {
    suspended: false,
    buried: false,
  },
): string {
  switch (reason) {
    case "live-card":
      return "This is the card on screen in Review.";
    case "no-target":
      return "Open Review to grade from Quick Find.";
    default:
      if (status.suspended) {
        return "This card is suspended. Preview only.";
      }
      if (status.buried) {
        return "This card is buried. Preview only.";
      }
      return "This card is not reviewable here.";
  }
}

function modeLabel(mode: QuickFindGradeMode | null): string {
  if (mode === null) {
    return "Checking…";
  }
  if (mode === "real") {
    return "Real review";
  }
  if (mode === "cram") {
    return "Cram (practice)";
  }
  return "Unavailable";
}

export const QuickFindWindow = forwardRef<
  QuickFindHandle,
  QuickFindWindowProps
>(function QuickFindWindow(
  { services, container, targetReviewPanelId, onClose },
  ref,
) {
  const { client, events } = services;
  const keywordRef = useRef<HTMLInputElement | null>(null);
  const resultIdRef = useRef(0);

  const [keyword, setKeyword] = useState("");
  const [meaning, setMeaning] = useState("");
  const [matchCase, setMatchCaseState] = useState(() => getMatchCase());
  const [searchPrefs, setSearchPrefs] = useState<SearchPrefs>(() =>
    getSearchPrefs(),
  );
  const [activeIndex, setActiveIndex] = useState(-1);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [side, setSide] = useState<"front" | "back">("front");

  const [gradeOpen, setGradeOpen] = useState(false);
  const [decision, setDecision] = useState<QuickFindGradeDecision | null>(
    null,
  );
  const [presentation, setPresentation] = useState<PresentationOut | null>(
    null,
  );
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [grading, setGrading] = useState(false);
  const [graded, setGraded] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const gradeLogIdRef = useRef<string | null>(null);
  const previewStartedAtRef = useRef(0);
  const trailLengthAtOpenRef = useRef(0);

  const search = useQuickFindSearch({
    client,
    keyword,
    meaning,
    matchCase,
    minSimilarity: searchPrefs.minSimilarity / 100,
    limit: 20,
  });

  useEffect(() => subscribeMatchCase(setMatchCaseState), []);
  useEffect(
    () => subscribeSearchPrefs(() => setSearchPrefs(getSearchPrefs())),
    [],
  );

  const focusSearch = useCallback(() => {
    keywordRef.current?.focus({ preventScroll: true });
  }, []);

  useImperativeHandle(ref, () => ({ focusSearch }), [focusSearch]);

  useEffect(() => {
    focusSearch();
  }, [focusSearch]);

  const clearGrade = useCallback(() => {
    setGradeOpen(false);
    setDecision(null);
    setPresentation(null);
    setSelectedOptionIds([]);
    setRevealed(false);
    setGradeError(null);
    setNotice(null);
    setGraded(false);
    gradeLogIdRef.current = null;
  }, []);

  const setPreviewCard = useCallback(
    (
      resultId: string,
      cardId: string,
      content: SessionCardContentOut,
      note: NoteOut | null,
    ) => {
      previewStartedAtRef.current = Date.now();
      setPreview({ status: "card", resultId, cardId, content, note });
      setSide("front");
      clearGrade();
      trailLengthAtOpenRef.current = targetReviewPanelId
        ? getReviewTrailSnapshot(targetReviewPanelId).length
        : 0;
    },
    [clearGrade, targetReviewPanelId],
  );

  const loadCard = useCallback(
    async (
      resultId: string,
      cardId: string,
      note: NoteOut | null,
    ): Promise<void> => {
      const token = ++resultIdRef.current;
      setPreview({ status: "loading", resultId });
      try {
        // Content is read-only and independent of scheduling eligibility, so
        // suspended and buried cards remain previewable; only grading uses the
        // review queues.
        const content = await client.getReviewCardContent(cardId);
        if (token !== resultIdRef.current) {
          return;
        }
        setPreviewCard(resultId, cardId, content, note);
      } catch (caught) {
        if (token !== resultIdRef.current) {
          return;
        }
        const missing =
          caught instanceof FsrsCardsApiError && caught.status === 404;
        setPreview({
          status: "unavailable",
          resultId,
          message: missing
            ? "This card no longer exists."
            : caught instanceof Error
              ? caught.message
              : "Could not load this card.",
        });
      }
    },
    [client, setPreviewCard],
  );

  const openResult = useCallback(
    async (result: QuickResult): Promise<void> => {
      if (result.kind === "card") {
        const note = await client.getNote(result.noteId).catch(() => null);
        await loadCard(result.id, result.cardId, note);
        return;
      }
      const token = ++resultIdRef.current;
      setPreview({ status: "loading", resultId: result.id });
      const note = await client.getNote(result.noteId).catch(() => null);
      if (token !== resultIdRef.current) {
        return;
      }
      if (!note || note.cards.length === 0) {
        setPreview({
          status: "unavailable",
          resultId: result.id,
          message: "This note has no cards to preview.",
        });
        return;
      }
      if (note.cards.length > 1) {
        setPreview({
          status: "chooser",
          resultId: result.id,
          note,
          cards: note.cards,
        });
        return;
      }
      await loadCard(result.id, note.cards[0]!.card_id, note);
    },
    [client, loadCard],
  );

  // The first result is a useful preview without requiring a click.
  const resultsKey = search.results.map((result) => result.id).join("\n");
  useEffect(() => {
    setActiveIndex(search.results.length > 0 ? 0 : -1);
    if (search.results.length > 0) {
      void openResult(search.results[0]!);
    } else {
      resultIdRef.current += 1;
      setPreview({ status: "idle" });
    }
    // A changed result set reopens its first row; the id key avoids repeating
    // when the same rows are re-rendered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultsKey]);

  const selectResult = useCallback(
    (index: number) => {
      const result = search.results[index];
      if (!result) {
        return;
      }
      setActiveIndex(index);
      void openResult(result);
    },
    [openResult, search.results],
  );

  const searchKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        selectResult(Math.min(activeIndex + 1, search.results.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        selectResult(Math.max(0, activeIndex - 1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        const result = search.results[activeIndex];
        if (result) {
          void openResult(result);
        }
      }
    },
    [activeIndex, openResult, search.results, selectResult],
  );

  /** Re-read availability and the safe mode immediately before grading. */
  const decideNow = useCallback(
    async (cardId: string): Promise<QuickFindAvailability> => {
      const [active, cramQueue, suspension, burial] = await Promise.all([
        client.getActiveSession(),
        client.getAdHocReviewQueue({
          mode: "cram",
          scope: adHocCardScope([cardId]),
        }),
        client.getCardSuspension(cardId).catch(() => null),
        client.getCardBurial(cardId).catch(() => null),
      ]);
      const hasActiveSession = active?.session.status === "active";
      const cramItem =
        cramQueue.items.find((item) => item.card_id === cardId) ?? null;
      let standardAvailable = false;
      if (!hasActiveSession) {
        try {
          const standard = await client.getAdHocReviewQueue({
            mode: "standard",
            scope: adHocCardScope([cardId]),
          });
          standardAvailable = standard.items.some(
            (item) => item.card_id === cardId,
          );
        } catch {
          standardAvailable = false;
        }
      }
      return {
        decision: decideQuickFindGrade({
          cramAvailable: cramItem !== null,
          standardAvailable,
          hasActiveSession: Boolean(hasActiveSession),
          cardId,
          liveCardId:
            targetReviewPanelId === null
              ? null
              : getReviewLiveCard(targetReviewPanelId),
          targetReviewPanelId,
        }),
        cramItem,
        suspended: suspension?.suspended ?? false,
        buried: burial?.buried ?? false,
      };
    },
    [client, targetReviewPanelId],
  );

  const beginGrade = useCallback(async () => {
    if (preview.status !== "card" || grading) {
      return;
    }
    const cardId = preview.cardId;
    setGradeOpen(true);
    setDecision(null);
    setGradeError(null);
    setNotice(null);
    setGraded(false);
    setRevealed(false);
    setSelectedOptionIds([]);
    setPresentation(null);
    setSide("front");
    setGrading(true);
    try {
      const next = await decideNow(cardId);
      setDecision(next.decision);
      if (next.decision.mode === "blocked") {
        setGradeError(blockedMessage(next.decision.reason, next));
        return;
      }
      if (isRecognitionMultipleChoice(preview.content)) {
        const served = await client.servePresentation({
          card_id: cardId,
          session_id: null,
        });
        setPresentation(served);
      }
    } catch (caught) {
      setGradeError(
        caught instanceof Error
          ? caught.message
          : "Could not prepare this grade.",
      );
    } finally {
      setGrading(false);
    }
  }, [client, decideNow, grading, preview]);

  const showAnswer = useCallback(async () => {
    if (preview.status !== "card" || decision === null) {
      return;
    }
    if (gradeOpen && presentation && presentation.answered_at === null) {
      if (selectedOptionIds.length === 0) {
        setGradeError("Select an answer first.");
        return;
      }
      setGrading(true);
      setGradeError(null);
      try {
        const answered = await client.answerPresentation(
          presentation.presentation_id,
          { selected_option_ids: selectedOptionIds },
        );
        setPresentation(answered);
        setSelectedOptionIds(answered.selected_option_ids ?? selectedOptionIds);
        setRevealed(true);
        setSide("back");
      } catch (caught) {
        setGradeError(
          caught instanceof Error
            ? caught.message
            : "Could not record the answer.",
        );
      } finally {
        setGrading(false);
      }
      return;
    }
    setRevealed(true);
    setSide("back");
  }, [
    client,
    decision,
    gradeOpen,
    preview,
    presentation,
    selectedOptionIds,
  ]);

  const grade = useCallback(
    async (rating: number) => {
      if (preview.status !== "card" || grading || graded || !revealed) {
        return;
      }
      const cardId = preview.cardId;
      const previewContent = preview.content;
      const targetPanelId = targetReviewPanelId;
      setGrading(true);
      setGradeError(null);
      setNotice(null);
      try {
        const current = await decideNow(cardId);
        setDecision(current.decision);
        if (current.decision.mode === "blocked") {
          setGradeError(blockedMessage(current.decision.reason, current));
          return;
        }
        const logId = gradeLogIdRef.current ?? crypto.randomUUID();
        gradeLogIdRef.current = logId;
        const durationMs = Math.max(
          0,
          Math.round(Date.now() - previewStartedAtRef.current),
        );
        const presentationId =
          presentation && presentation.answered_at !== null
            ? presentation.presentation_id
            : null;
        let mode = current.decision.mode;
        let scheduled = true;
        let finalNotice: string | null = null;
        if (mode === "real") {
          try {
            await client.submitReview(
              {
                session_id: null,
                card_id: cardId,
                rating,
                duration_ms: durationMs,
                review_log_id: logId,
                ...(presentationId ? { presentation_id: presentationId } : {}),
              },
              "full",
            );
          } catch (caught) {
            if (!isDailyLimitError(caught)) {
              throw caught;
            }
            const cram = await client.gradeCram({
              card_id: cardId,
              rating,
              duration_ms: durationMs,
              review_log_id: logId,
              ...(presentationId ? { presentation_id: presentationId } : {}),
            });
            mode = "cram";
            scheduled = cram.scheduled;
            finalNotice = "Daily limit reached — graded as Cram practice.";
          }
        } else {
          const cram = await client.gradeCram({
            card_id: cardId,
            rating,
            duration_ms: durationMs,
            review_log_id: logId,
            ...(presentationId ? { presentation_id: presentationId } : {}),
          });
          scheduled = cram.scheduled;
        }

        if (targetPanelId !== null && current.cramItem !== null) {
          if (
            trailLengthAtOpenRef.current > 0 &&
            getReviewTrailSnapshot(targetPanelId).length === 0
          ) {
            finalNotice = finalNotice
              ? `${finalNotice} Review's trail was reset.`
              : "Review's trail was reset.";
          }
          appendReviewTrail(
            targetPanelId,
            buildQuickFindTrailEntry({
              id: logId,
              // Keep the exact content the reviewer previewed; the queue item
              // supplies the scheduling fields the comparison trail needs.
              card: {
                ...fromStreamItem(current.cramItem),
                content: previewContent,
              },
              rating,
              presentation,
              selectedOptionIds,
              mode,
            }),
          );
          events.emit("review.quickFindGraded", {
            panelId: targetPanelId,
            cardId,
            source: mode,
            scheduled,
          });
        }
        setGraded(true);
        gradeLogIdRef.current = null;
        setNotice(
          finalNotice ??
            (mode === "cram"
              ? scheduled
                ? "Scheduled."
                : "Practice only — schedule unchanged."
              : "Review logged."),
        );
      } catch (caught) {
        setGradeError(
          caught instanceof Error
            ? caught.message
            : "Could not grade this card.",
        );
      } finally {
        setGrading(false);
      }
    },
    [
      decideNow,
      events,
      graded,
      grading,
      presentation,
      preview,
      revealed,
      selectedOptionIds,
      targetReviewPanelId,
    ],
  );

  const handleClose = useCallback(() => {
    if (grading) {
      return;
    }
    onClose();
  }, [grading, onClose]);

  const recognition =
    preview.status === "card" &&
    isRecognitionMultipleChoice(preview.content);
  const gradeReady = decision?.mode === "real" || decision?.mode === "cram";
  const showGradeOptions = gradeOpen && gradeReady && !graded;
  const choiceSelected = selectedOptionIds;

  const previewContent = useMemo(() => {
    if (preview.status !== "card") {
      return null;
    }
    return (
      <QuickFindCard
        content={preview.content}
        note={preview.note}
        side={side}
        presentation={gradeOpen ? presentation : null}
        selectedOptionIds={choiceSelected}
        onSelectionChange={
          showGradeOptions && recognition
            ? (keys) => setSelectedOptionIds(keys)
            : undefined
        }
        interactive={Boolean(showGradeOptions && recognition)}
        disabled={grading}
      />
    );
  }, [
    choiceSelected,
    gradeOpen,
    grading,
    presentation,
    preview,
    recognition,
    showGradeOptions,
    side,
  ]);

  const gradePanel = gradeOpen && preview.status === "card" ? (
    <div className={styles.grade} data-testid="quick-find-grade">
      <div className={styles.gradeHeader}>
        <span
          className={`${styles.modeBadge} ${
            decision?.mode === "real"
              ? styles.modeReal
              : decision?.mode === "cram"
                ? styles.modeCram
                : decision?.mode === "blocked"
                  ? styles.modeBlocked
                  : ""
          }`}
          data-testid="quick-find-mode"
        >
          {modeLabel(decision?.mode ?? null)}
        </span>
        {gradeReady && !graded ? (
          <button
            className={styles.primary}
            type="button"
            disabled={grading || revealed}
            onClick={() => void showAnswer()}
          >
            Show answer
          </button>
        ) : null}
      </div>
      {decision?.mode === "cram" && !graded ? (
        <p className={styles.hint}>
          The first Cram grade of a card each study day changes its schedule;
          later grades are practice only.
        </p>
      ) : null}
      {gradeError ? (
        <p className={styles.error} role="alert" data-testid="quick-find-error">
          {gradeError}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status" data-testid="quick-find-notice">
          {notice}
        </p>
      ) : null}
      <div className={styles.ratings} data-testid="quick-find-ratings">
        {RATINGS.map(({ rating, label }) => (
          <button
            key={rating}
            className={styles.rating}
            type="button"
            disabled={!revealed || grading || graded || !gradeReady}
            onClick={() => void grade(rating)}
          >
            {label}
          </button>
        ))}
      </div>
      {graded ? (
        <button
          className={styles.secondary}
          type="button"
          onClick={() => {
            clearGrade();
            setSide("front");
          }}
        >
          Preview again
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <FloatingWindow
      title="Quick Find"
      ariaLabel="Quick Find"
      closeLabel="Close Quick Find"
      resizeLabel="Resize Quick Find"
      onClose={handleClose}
      container={container}
      modal
      preferredWidth={960}
      preferredHeight={640}
      minWidth={560}
      minHeight={380}
      testId="quick-find-window"
      rememberSizeKey="quick-find"
    >
      <div className={styles.layout}>
        <div className={styles.searchRow}>
          <SearchFields
            keyword={{
              value: keyword,
              onChange: setKeyword,
              onKeyDown: searchKeyDown,
              inputRef: keywordRef,
              label: "Find cards",
              placeholder: "Search cards…",
            }}
            meaning={{
              value: meaning,
              onChange: setMeaning,
              onKeyDown: searchKeyDown,
              label: "Find cards by meaning",
              placeholder: "Meaning (semantic)…",
            }}
            matchCase={matchCase}
            onToggleMatchCase={() => setMatchCaseState((current) => !current)}
            onClear={() => {
              setKeyword("");
              setMeaning("");
            }}
            clearDisabled={keyword === "" && meaning === ""}
            clearTitle="Clear the search"
            helpSubject="quick find"
            helpHint="Search and grade a card without leaving Review."
            testId="quick-find-search"
          />
        </div>
        <div className={styles.body}>
          <div className={styles.resultsPane}>
            {search.status === "error" ? (
              <p className={styles.error} role="alert">
                {search.error}
              </p>
            ) : null}
            {search.status === "idle" ? (
              <p className={styles.hint}>
                Type to find a card. Preview it, then grade it in isolation.
              </p>
            ) : null}
            <ul
              className={styles.results}
              role="listbox"
              aria-label="Quick Find results"
              data-testid="quick-find-results"
            >
              {search.results.map((result, index) => (
                <li key={result.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`${styles.result} ${
                      index === activeIndex ? styles.resultActive : ""
                    }`}
                    data-testid="quick-find-result"
                    onClick={() => selectResult(index)}
                  >
                    <span className={styles.resultPrimary}>
                      {result.primary}
                    </span>
                    {result.secondary ? (
                      <span className={styles.resultSecondary}>
                        {result.secondary}
                      </span>
                    ) : null}
                    <span className={styles.resultKind}>
                      {result.kind === "card" ? "Card" : "Note"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {search.matched !== null &&
            search.results.length < search.matched ? (
              <p className={styles.hint}>
                Showing {search.results.length} of {search.matched}.
              </p>
            ) : null}
          </div>
          <div className={styles.previewPane} data-testid="quick-find-preview">
            {preview.status === "loading" ? (
              <p className={styles.hint}>Loading card…</p>
            ) : null}
            {preview.status === "unavailable" ? (
              <p className={styles.error} role="status">
                {preview.message}
              </p>
            ) : null}
            {preview.status === "chooser" ? (
              <div>
                <p className={styles.hint}>Choose a card from this note:</p>
                <div className={styles.chooser}>
                  {preview.cards.map((card) => (
                    <button
                      key={card.card_id}
                      className={styles.secondary}
                      type="button"
                      onClick={() =>
                        void loadCard(
                          preview.resultId,
                          card.card_id,
                          preview.note,
                        )
                      }
                    >
                      {card.template || `Card ${card.ordinal + 1}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {preview.status === "card" ? (
              <>
                <div className={styles.previewActions}>
                  <button
                    className={styles.secondary}
                    type="button"
                    aria-pressed={side === "front"}
                    onClick={() => setSide("front")}
                  >
                    Front
                  </button>
                  <button
                    className={styles.secondary}
                    type="button"
                    aria-pressed={side === "back"}
                    onClick={() => setSide("back")}
                  >
                    Back
                  </button>
                  {!gradeOpen ? (
                    <button
                      className={styles.primary}
                      type="button"
                      data-testid="quick-find-grade-button"
                      onClick={() => void beginGrade()}
                    >
                      Grade this card
                    </button>
                  ) : null}
                </div>
                <div className={styles.cardHost}>{previewContent}</div>
              </>
            ) : null}
            {gradePanel}
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
});
