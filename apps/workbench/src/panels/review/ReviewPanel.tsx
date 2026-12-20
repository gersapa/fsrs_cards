import {
  type CardImportanceOut,
  type CardRetentionOut,
  type CardStatsOut,
  type DeckOut,
  FsrsCardsApiError,
  type ImportanceLabelOut,
  NoteOut,
  type NoteTypeOut,
  PresetOptionsOut,
  PresentationOut,
  PreviewOut,
  PreviewOutcomeOut,
  ReviewHistoryRowOut,
  ReviewStreamOut,
  SessionCardContentOut,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { MediaLinkViewer } from "../../media/MediaLinkViewer";
import {
  imageViewerRequestKey,
  inlineImageOpenRequest,
  reviewSurfaceImageViewerSize,
  type ImageViewerOpenRequest,
  type ImageViewerWindowSize,
} from "../../media/imageViewer";
import { CardMarkdown } from "../../noteTypes/CardMarkdown";
import { OcclusionCard } from "../../noteTypes/OcclusionCard";
import { occlusionViewFromContent } from "../../noteTypes/occlusion";
import {
  TemplateSegments,
  typeSegmentKey,
} from "../../noteTypes/TemplateSegments";
import {
  formatCorrectAnswers,
  type ChoiceRow,
} from "../../noteTypes/cardSegments";
import { scopedCardCss } from "../../noteTypes/defaultCardCss";
import {
  applyInlineFormat,
  applyNoteFieldFormat,
  deleteInlineRange,
  deleteNoteFieldRange,
  insertInlineText,
  insertNoteFieldText,
  locateNoteFieldCaret,
  locateNoteFieldSelection,
  replaceInlineSelection,
  replaceNoteFieldSelection,
  type InlineFormat,
  type InlineFormatState,
  type SourceRange,
} from "../../noteTypes/inlineFormat";
import {
  caretOffsetAfterDelete,
  InlineEditHistory,
  type InlineEditKind,
} from "../../noteTypes/inlineEditHistory";
import type {
  CardMarkdownCaretTarget,
  CardMarkdownCaretRequest,
  CardMarkdownFormatting,
  CardMarkdownSelectionMenuRequest,
  CaretHistoryRestore,
} from "../../noteTypes/inlineFormatSelection";
import { CaretSymbolMenu } from "../../noteTypes/CaretSymbolMenu";
import { SelectionFormatToolbar } from "../../noteTypes/SelectionFormatMenu";
import { htmlToText } from "../../noteTypes/templateLanguage";
import { useServices } from "../../shell/PanelServicesContext";
import { primeNoteEditor } from "../../shell/noteEditorSeed";
import { primeReferenceData } from "../../shell/referenceData";
import {
  CardPropertiesMenu,
  type CardPropertiesRow,
} from "../../shell/CardPropertiesMenu";
import { ContextMenu } from "../../shell/ContextMenu";
import { DeckPickerDialog } from "../../shell/DeckPickerDialog";
import { resolveCardToolShortcut } from "../../shell/cardToolShortcuts";
import { DialogFrame } from "../../shell/DialogFrame";
import { FloatingWindow } from "../../shell/FloatingWindow";
import { HelpButton } from "../../shell/HelpButton";
import { NewDeckDialog } from "../../shell/NewDeckDialog";
import { NoteTypePickerDialog } from "../../shell/NoteTypePickerDialog";
import {
  resolveReviewHistoryOpenShortcut,
  reviewShortcutOwnsTarget,
} from "../../shell/reviewHistory";
import {
  normalizeQuickNoteSelection,
  type QuickNoteText,
} from "../../shell/fastAdd/selectionCapture";

import { deckDisplayPath } from "../../shell/deckPath";
import { RescheduleDialog } from "../../shell/reschedule/RescheduleDialog";
import type { RescheduleCard } from "../../shell/reschedule/rescheduleMath";
import {
  getReviewScope,
  type ReviewScope,
} from "../../shell/reviewScope";
import {
  getReviewNextCard,
  subscribeReviewNextCard,
} from "../../shell/reviewPreferences";
import { getGradeFeedbackDelay } from "../../shell/gradeFeedbackPreferences";
import {
  getReviewTheaterPreferences,
  subscribeReviewTheaterPreferences,
} from "../../shell/reviewTheaterPreferences";
import {
  getGradingButtonStyle,
  subscribeGradingButtonStyle,
  type GradingButtonStyle,
} from "../../theme/gradingButtons";
import gradingStyles from "../../theme/gradingButtons.module.css";
import type { DeckLabelLookup } from "../../shell/sessionLabel";
import {
  clearReviewCardSubject,
  setReviewCardDeck,
  setReviewCardSubject,
  type ReviewCardSubject,
} from "../../shell/reviewCardScope";
import {
  adHocCardScope,
  clearPendingAdHocReview,
  reviewQueueBody,
  shouldReturnToSession,
  streamWithoutCard,
  streamWithoutCards,
  takePendingAdHocReview,
  type AdHocReviewRequest,
} from "../../shell/adHocReview";
import { takePendingGuestBatch } from "../../shell/guestBatch";
import {
  guestAdvance,
  guestCurrentItem,
  guestDisplayKey,
  guestHistorySource,
  guestItems,
  guestReinsert,
  isDailyLimitError,
  resolveSingleCardMode,
  startGuestBatchState,
  type GuestBatchRequest,
  type GuestBatchState,
  type GuestMode,
} from "../../shell/guestReview";
import { setReviewLive } from "../../shell/reviewSurface";
import type { PanelProps } from "../../shell/types";
import { FlagButton, type FlagButtonHandle } from "../../shell/FlagButton";
import { FlagGlyph } from "../../shell/FlagGlyph";
import { flagLabel, rememberLastFlag } from "../../shell/flags";
import { answerAutoAdvance, questionAutoAdvance } from "./autoAdvance";
import { CardActionsMenu } from "../../shell/CardActionsMenu";
import { SkipCardDialog } from "./SkipCardDialog";
import type { CardActionsTab } from "../../shell/cardActionsMenuModel";
import {
  cardSelection,
  isIgnoredPronunciationTarget,
  wordAtPoint,
} from "./pronunciationSelection";
import { usePronounce } from "./usePronounce";
import { useCardBodyHeightVar } from "./useCardBodyHeightVar";
import { ReviewEndScreen } from "./ReviewEndScreen";
import {
  ReviewHistoryFooter,
  ReviewPeekControls,
} from "./ReviewHistoryControls";
import { ReviewPeekCard } from "./ReviewPeekCard";
import { truncateNoteTypeName } from "./reviewKicker";
import { ReviewStatsSidebar } from "./ReviewStatsSidebar";
import {
  buildHistoryEntry,
  canStepHistory,
  freezePeekClock,
  pushHistoryEntry,
  removeHistoryCard,
  removeHistoryEntry,
  restorePeekClock,
  stepHistoryIndex,
  togglePeekSide,
  type HistoryDirection,
  type PeekClockSnapshot,
  type PeekHistorySource,
  type PeekSide,
  type ReviewHistoryEntry,
  type ReviewRegisterMode,
  TRAIL_MODE_LABELS,
} from "./reviewPeekHistory";
import {
  getReviewTrailSnapshot,
  readReviewTrail,
  subscribeReviewTrail,
  writeReviewTrail,
} from "./reviewTrailStore";
import {
  clearReviewEditorReturn,
  peekReviewEditorReturn,
  planReviewEditorReturn,
  rememberReviewEditorReturn,
  takeReviewEditorReturn,
  type GuestSurfaceSnapshot,
  type PendingAdvance,
  type ReviewEditorPeek,
} from "../../shell/reviewEditorReturn";
import { replaceReviewTrailCardContent } from "../../shell/reviewTrailRefresh";
import type { ReviewOverlay } from "../../shell/events";
import { setReviewLiveCard } from "../../shell/reviewLiveCard";
import {
  readReviewCompletion,
  writeReviewCompletion,
} from "./reviewCompletionStore";
import {
  escapeActionFor,
} from "./reviewNavigation";
import {
  presentationEscapeActionFor,
  togglePresentation,
  type ReviewPresentation,
  type ReviewPresentationMode,
} from "./reviewPresentation";
import {
  readReviewPresentationMode,
  rememberReviewPresentationMode,
} from "./reviewPresentationSession";
import { ReviewActionBar } from "./ReviewActionBar";
import {
  REVIEW_MENU_Z,
  ReviewPresentationSurface,
} from "./ReviewPresentationSurface";
import {
  buildReviewCardCopyText,
  buildReviewHistoryCopyText,
  copyTextToClipboard,
} from "./reviewCopy";
import {
  resolveReviewBuryShortcut,
  resolveReviewCopyShortcut,
  resolveReviewHistoryShortcut,
  resolveReviewScrollShortcut,
} from "./reviewShortcuts";
import { emptyReviewMessage, reviewCompleted } from "./reviewEmptyState";
import {
  getOverviewScope,
} from "../../shell/overviewScope";
import { overviewScopeForReview } from "../../shell/reviewOverviewReturn";
import {
  sessionLimitRows,
  sessionModeLabel,
  sessionTargetRows,
} from "../../shell/sessionMetrics";
import { typedAnswerMatches, typedSegmentMatches } from "./typedAnswer";

import { EXPLAIN_CARD_PROMPT, REWRITE_CARD_PROMPT } from "../../shell/assistantPrompts";
import {
  currentSessionItem,
  describeSessionCounts,
  describeStreamCounts,
  fromSessionItem,
  fromStreamItem,
  patchSessionState,
  selectionModeFor,
  sessionDisplayKey,
  streamCountSegments,
  streamDisplayKey,
  streamFirstItem,
  type ReviewCardView,
  type StreamCountTone,
} from "./reviewStream";
import {
  forcedItem,
  nextUndo,
  peekUndoHint,
  undoHint,
  type LastGrade,
} from "./undoModel";
import styles from "./ReviewPanel.module.css";

const STATS_OPEN_KEY = "fsrs-cards.review.stats-open.v1";

/** Map a card state to its legend color class. */
const STATE_CLASSES: readonly (string | undefined)[] = [
  styles.stateNew,
  styles.stateLearning,
  styles.stateReview,
  styles.stateRelearning,
];

/** The stream-count colors; used by the Review header counts. */
const STREAM_COUNT_CLASSES: Record<StreamCountTone, string | undefined> = {
  due: styles.countDue,
  learning: styles.countLearning,
  review: styles.countReview,
  new: styles.countNew,
};

const GRADING_STYLE_CLASS: Record<GradingButtonStyle, string> = {
  "tinted-fill": gradingStyles.tint ?? "",
  "soft-wash": gradingStyles.wash ?? "",
  "tinted-outline": gradingStyles.outline ?? "",
};

const IMPORTANCE_TIER_LABELS: Record<"a" | "b" | "c", string> = {
  a: "Vital",
  b: "High-Yield",
  c: "Testable",
};

function formatImportanceLabel(
  labels: ImportanceLabelOut[],
  tier: "a" | "b" | "c",
): string {
  return (
    labels.find((entry) => entry.tier === tier)?.label ??
    IMPORTANCE_TIER_LABELS[tier]
  );
}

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
/** A past card cannot be rated: buttons keep Space/Enter for their own action. */
const PEEK_FLIP_KEEPS_KEY =
  "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu'], button";

/** The card surface the editor was opened from, restored on the return mount. */
interface ReturnedCardSurface {
  key: string;
  revealed: boolean;
  selectedOptionIds: readonly string[];
  typedInput: string;
  typedInputs: Readonly<Record<string, string>>;
  presentation: PresentationOut | null;
  frozenMs: number | null;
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

/**
 * The countdown text owns its 250 ms tick so the review panel does not
 * re-render four times a second while a card is shown.
 */
function ReviewTimer({
  shownAt,
  frozenMs,
}: {
  shownAt: number;
  frozenMs: number | null;
}) {
  const current = () =>
    frozenMs ?? (shownAt > 0 ? Math.max(0, Date.now() - shownAt) : 0);
  const [elapsed, setElapsed] = useState(current);
  useEffect(() => {
    if (frozenMs !== null) {
      setElapsed(frozenMs);
      return;
    }
    setElapsed(shownAt > 0 ? Math.max(0, Date.now() - shownAt) : 0);
    const handle = window.setInterval(() => {
      setElapsed(shownAt > 0 ? Math.max(0, Date.now() - shownAt) : 0);
    }, 250);
    return () => window.clearInterval(handle);
  }, [frozenMs, shownAt]);
  return <>{(elapsed / 1000).toFixed(1)}s</>;
}

/** Resolve once the deadline has passed; already-past deadlines resolve now. */
function waitUntilDeadline(deadline: number): Promise<void> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, remaining);
  });
}

export function ReviewPanel({ instance, active }: PanelProps) {
  const { client, events } = useServices();
  // A Notes-editor round trip remounts this pane. Read (do not consume) the
  // record left by requestNoteEdit: the first load must already run in the same
  // queue mode, and the card is restored once that load lands.
  const [editorReturn] = useState(() => peekReviewEditorReturn(instance.id));
  const [state, setState] = useState<SessionStateOut | null>(null);
  const [stream, setStream] = useState<ReviewStreamOut | null>(() => {
    // A cram queue is local: `load` returns the stored original without
    // setting the stream, so paint it here without the graded cards.
    const cram = editorReturn?.cram;
    return cram ? streamWithoutCards(cram.original, new Set(cram.graded)) : null;
  });
  const [adHoc, setAdHoc] = useState<AdHocReviewRequest | null>(
    editorReturn?.adHoc ?? null,
  );
  const [cramPractice, setCramPractice] = useState<PreviewOutcomeOut | null>(
    editorReturn?.cram?.practice ?? null,
  );
  const adHocRef = useRef<AdHocReviewRequest | null>(adHoc);
  const adHocHadItemsRef = useRef(false);
  const adHocHadSessionRef = useRef(false);
  const cramLoadedRef = useRef(editorReturn?.cram != null);
  const cramOriginalRef = useRef<ReviewStreamOut | null>(
    editorReturn?.cram?.original ?? null,
  );
  const cramGradedIdsRef = useRef<Set<string>>(
    new Set(editorReturn?.cram?.graded ?? []),
  );
  const pendingCramCardIdRef = useRef<string | null>(null);
  const [deckScope, setDeckScope] = useState<ReviewScope>(() => getReviewScope());
  const [preview, setPreview] = useState<PreviewOut | null>(null);
  const [stats, setStats] = useState<CardStatsOut | null>(null);
  const [presentation, setPresentation] = useState<PresentationOut | null>(
    editorReturn?.presentation ?? null,
  );
  // Presentation is UI-only and never enters the layout. The appearance
  // preferences (scrim transparency and maximum width) are profile-local.
  // A presentation mode belongs to this Review pane for the session. A child
  // pane (the Notes editor, Browse, …) replaces Review, so the mode is kept
  // outside the component and restored before paint when the same pane comes
  // back. Reading it once through a ref keeps React StrictMode's simulated
  // effect remount from re-reading a value the mirror effect already cleared.
  // While the pane is inactive it renders normally (see `surfacePresentation`)
  // instead of leaving a stranded surface behind.
  const [presentationMode, setPresentationMode] =
    useState<ReviewPresentation>("normal");
  const rememberedPresentationModeRef = useRef<ReviewPresentation | null>(null);
  if (rememberedPresentationModeRef.current === null) {
    rememberedPresentationModeRef.current = readReviewPresentationMode(
      instance.id,
    );
  }
  useLayoutEffect(() => {
    setPresentationMode(rememberedPresentationModeRef.current ?? "normal");
  }, [instance.id]);
  useLayoutEffect(() => {
    rememberReviewPresentationMode(instance.id, presentationMode);
  }, [instance.id, presentationMode]);
  // The mode is a preference for this pane; only the active pane shows it. An
  // inactive pane renders normally so it cannot leave a fixed surface or scrim
  // over another pane, and the mode reapplies when Review is active again.
  const surfacePresentation: ReviewPresentation =
    active !== true ? "normal" : presentationMode;
  // Bumped when the pane moves to or from a detached window; the key effects
  // depend on it so their listeners rebind to the new owner window.
  const [documentEpoch, setDocumentEpoch] = useState(0);
  const [theaterPreferences, setTheaterPreferences] = useState(
    getReviewTheaterPreferences,
  );
  // The floating Review header sits over the card instead of above it. Its
  // chip opens the full controls on hover, focus, or click; the controls only
  // exist in the DOM while expanded so keyboard order skips them otherwise.
  const [headerExpanded, setHeaderExpanded] = useState(false);
  const headerControlsId = useId();
  const [gradingStyle, setGradingStyle] =
    useState<GradingButtonStyle>(getGradingButtonStyle);
  const previousPresentationModeRef = useRef(presentationMode);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [typedInput, setTypedInput] = useState("");
  const [typedInputs, setTypedInputs] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<ReviewHistoryRowOut[]>([]);
  // The graded card stays on screen until Next card; its queue update waits.
  // A round trip through the Notes editor restores the pause it held.
  const [pendingAdvance, setPendingAdvance] = useState<PendingAdvance | null>(
    editorReturn?.pending ?? null,
  );
  const pendingAdvanceRef = useRef<PendingAdvance | null>(
    editorReturn?.pending ?? null,
  );
  // The card the editor was opened from, shown until the learner advances.
  const [returnedCard, setReturnedCard] = useState<{
    item: ReviewCardView;
    displayKey: string;
  } | null>(null);
  const returnAppliedRef = useRef(false);
  const pendingAdHocTookRef = useRef(false);
  const surfaceRestoreRef = useRef<ReturnedCardSurface | null>(null);
  // Set when a live queue refresh arrives while the graded pause is showing.
  const [revealed, setRevealed] = useState(false);
  const revealedRef = useRef(false);
  const [presetOptions, setPresetOptions] = useState<PresetOptionsOut | null>(null);
  const [timerFrozenMs, setTimerFrozenMs] = useState<number | null>(
    editorReturn?.frozenMs ?? null,
  );
  const [reminder, setReminder] = useState<string | null>(null);
  const shownAtRef = useRef(0);
  const frozenMsRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // The grade just submitted stays highlighted for the profile's confirmation
  // delay; only the visible card swap waits, never the review or queue work.
  const [gradeFeedback, setGradeFeedback] = useState<{
    rating: number;
  } | null>(null);
  const gradeFeedbackRef = useRef<{ rating: number } | null>(null);
  const gradeFeedbackTimerRef = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(readStatsOpen);
  const [statsRefreshKey, setStatsRefreshKey] = useState(0);
  // Keyed by session/card so React StrictMode's double effect run reuses the
  // first request instead of leaving the card stuck on "Shuffling options…".
  const servedPresentationRef = useRef<{
    key: string | null;
    promise: Promise<PresentationOut>;
  } | null>(null);
  // A card answered before the editor opened keeps its served presentation;
  // re-serving would shuffle its choices again on the return mount.
  if (
    servedPresentationRef.current === null &&
    editorReturn?.presentation &&
    editorReturn.displayKey
  ) {
    servedPresentationRef.current = {
      key: editorReturn.displayKey,
      promise: Promise.resolve(editorReturn.presentation),
    };
  }
  const [flag, setFlag] = useState(0);
  const [buriedUntil, setBuriedUntil] = useState<string | null>(null);
  const [cardSuspended, setCardSuspended] = useState(false);
  const [note, setNote] = useState<NoteOut | null>(null);
  const noteRef = useRef<NoteOut | null>(null);
  useEffect(() => {
    noteRef.current = note;
  }, [note]);
  const inlineHistoryRef = useRef(new Map<string, InlineEditHistory>());
  const inlinePersistRef = useRef(
    new Map<
      string,
      {
        scope: "live" | "peek";
        cardId: string;
        noteId: string;
        pendingFields: Record<string, string> | null;
        confirmedFields: Record<string, string>;
        saving: boolean;
      }
    >(),
  );
  // The activity bar's Add action prefills the editor with this card's deck.
  useEffect(() => {
    setReviewCardDeck(note?.deck_id ?? null);
    return () => setReviewCardDeck(null);
  }, [note]);
  // Warm the Notes editor's reference cache so E can paint fields from memory.
  useEffect(() => {
    primeReferenceData(client);
  }, [client]);
  const [cardImportance, setCardImportance] = useState<CardImportanceOut | null>(
    null,
  );
  const [importanceLabels, setImportanceLabels] = useState<
    ImportanceLabelOut[]
  >([
    { tier: "a", label: "Vital", value: 9 },
    { tier: "b", label: "High-Yield", value: 5 },
    { tier: "c", label: "Testable", value: 2 },
  ]);
  const [retentionOptions, setRetentionOptions] = useState<number[]>([
    0.8, 0.85, 0.9, 0.95, 0.97,
  ]);
  const [ratingKeys, setRatingKeys] = useState<Record<number, string>>({
    1: "1",
    2: "2",
    3: "3",
    4: "4",
  });
  const [rescheduleCard, setRescheduleCard] = useState<RescheduleCard | null>(
    null,
  );
  const [skipDialogCardId, setSkipDialogCardId] = useState<string | null>(null);
  const [cardRetention, setCardRetention] = useState<CardRetentionOut | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const propertiesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const propertiesOverlayOpenRef = useRef(false);
  const [propertiesFocusRow, setPropertiesFocusRow] =
    useState<CardPropertiesRow | null>(null);
  const [propertiesInitialFocus, setPropertiesInitialFocus] = useState<
    "importance" | null
  >(null);
  const [flagOpen, setFlagOpen] = useState(false);
  const flagTriggerRef = useRef<HTMLButtonElement | null>(null);
  const flagButtonRef = useRef<FlagButtonHandle | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsTriggerRef = useRef<HTMLButtonElement | null>(null);
  /** The Card actions tab to reopen after the Deck options window closes. */
  const [actionsReturnTab, setActionsReturnTab] = useState<CardActionsTab | null>(
    null,
  );
  const deckOptionsFromActionsRef = useRef(false);
  const [propertiesReturnRow, setPropertiesReturnRow] =
    useState<CardPropertiesRow | null>(null);
  const [propertiesLoading, setPropertiesLoading] = useState(false);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[] | null>(null);
  const [noteTypePickerTarget, setNoteTypePickerTarget] = useState<{
    noteId: string;
    selectedKey: string;
  } | null>(null);
  const [deckPickerTarget, setDeckPickerTarget] = useState<{
    noteId: string;
    currentDeckId: string | null;
  } | null>(null);
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [deckPickerInitialId, setDeckPickerInitialId] = useState<string | null>(
    null,
  );
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [newDeckOrigin, setNewDeckOrigin] = useState<"deck-picker" | null>(null);
  const [propertiesOrigin, setPropertiesOrigin] = useState<"live" | "peek">(
    "live",
  );
  const [pendingTypeChange, setPendingTypeChange] = useState<{
    key: string;
    name: string;
    noteId: string;
  } | null>(null);
  const [pendingDeckChange, setPendingDeckChange] = useState<{
    deckId: string;
    label: string;
    noteId: string;
  } | null>(null);
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeNotice, setChangeNotice] = useState<string | null>(null);
  const [peekState, setPeekState] = useState<{
    note: NoteOut | null;
    flag: number;
    buried: boolean;
    suspended: boolean;
    importance: CardImportanceOut | null;
    retention: CardRetentionOut | null;
  } | null>(null);
  const [peekStateLoading, setPeekStateLoading] = useState(false);
  const peekNoteRef = useRef<NoteOut | null>(null);
  useEffect(() => {
    peekNoteRef.current = peekState?.note ?? null;
  }, [peekState?.note]);
  const [peekActionBusy, setPeekActionBusy] = useState(false);
  const [peekPropertiesOpen, setPeekPropertiesOpen] = useState(false);
  const peekPropertiesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [peekPropertiesFocusRow, setPeekPropertiesFocusRow] =
    useState<CardPropertiesRow | null>(null);
  const [peekPropertiesInitialFocus, setPeekPropertiesInitialFocus] = useState<
    "importance" | null
  >(null);
  const [peekFlagOpen, setPeekFlagOpen] = useState(false);
  const peekFlagTriggerRef = useRef<HTMLButtonElement | null>(null);
  const peekFlagButtonRef = useRef<FlagButtonHandle | null>(null);
  const [peekActionsOpen, setPeekActionsOpen] = useState(false);
  const peekActionsTriggerRef = useRef<HTMLButtonElement | null>(null);
  // The shortcut listener is rebound in a passive effect; read the open menus
  // from a ref so the first key after a menu opens is never handled by the
  // previous render's closure.
  const openMenusRef = useRef({
    flagOpen,
    peekFlagOpen,
    propertiesOpen,
    peekPropertiesOpen,
    actionsOpen,
    peekActionsOpen,
  });
  openMenusRef.current = {
    flagOpen,
    peekFlagOpen,
    propertiesOpen,
    peekPropertiesOpen,
    actionsOpen,
    peekActionsOpen,
  };
  // The Deck tab's floating options window pauses the reviewer; closing it
  // restarts the current repetition.
  const [deckOptionsOpen, setDeckOptionsOpen] = useState(false);
  const [timerEpoch, setTimerEpoch] = useState(0);
  const [presentationEpoch, setPresentationEpoch] = useState(0);
  const [presetOptionsEpoch, setPresetOptionsEpoch] = useState(0);
  const [focusEpoch, setFocusEpoch] = useState(0);
  const [selectionMenu, setSelectionMenu] = useState<{
    x: number;
    y: number;
    selection: QuickNoteText;
    formatting?: {
      active: InlineFormatState;
      busy: boolean;
      apply: (format: InlineFormat) => Promise<void>;
      replace: (text: string) => Promise<void>;
    };
  } | null>(null);
  const [caretMenu, setCaretMenu] = useState<{
    x: number;
    y: number;
    busy: boolean;
    target: CardMarkdownCaretTarget;
  } | null>(null);
  const reviewRootRef = useRef<HTMLElement | null>(null);
  const [imageViewer, setImageViewer] = useState<
    (ImageViewerOpenRequest & {
      container: Element;
      surfaceSize: ImageViewerWindowSize | null;
      fitKey: ReviewPresentation;
    }) | null
  >(null);
  const [cardBodyElement, setCardBodyElement] = useState<HTMLElement | null>(
    null,
  );
  useCardBodyHeightVar(cardBodyElement);

  /** Open the floating viewer at the current Review surface size. */
  const openImageViewer = useCallback(
    (request: ImageViewerOpenRequest, container: Element) => {
      const root = reviewRootRef.current;
      const surfaceSize =
        root === null
          ? null
          : reviewSurfaceImageViewerSize(root.getBoundingClientRect());
      setImageViewer({
        ...request,
        container,
        surfaceSize,
        fitKey: surfacePresentation,
      });
    },
    [surfacePresentation],
  );

  /**
   * Open a double-clicked inline library image in the floating viewer. Returns
   * true when it consumed the event so the pronunciation path can be skipped.
   */
  const openImageFromDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>): boolean => {
      const target = event.target;
      if (
        target === null ||
        typeof (target as Element).closest !== "function"
      ) {
        return false;
      }
      const request = inlineImageOpenRequest(
        target as Element,
        event.currentTarget,
      );
      if (request === null) {
        return false;
      }
      event.preventDefault();
      event.stopPropagation();
      openImageViewer(request, event.currentTarget);
      return true;
    },
    [openImageViewer],
  );

  /**
   * Back-side single click: only images that show the hover affordance (the
   * zoom frame) open here. Double-click remains the universal fallback.
   */
  const openImageFromClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.detail > 1
      ) {
        return;
      }
      const target = event.target;
      if (
        target === null ||
        typeof (target as Element).closest !== "function"
      ) {
        return;
      }
      const request = inlineImageOpenRequest(
        target as Element,
        event.currentTarget,
        { requireBackSide: true, requireZoomable: true },
      );
      if (request === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      openImageViewer(request, event.currentTarget);
    },
    [openImageViewer],
  );
  const showAnswerRef = useRef<HTMLButtonElement | null>(null);
  const restartRepetitionRef = useRef<() => void>(() => {});
  const activeCardIdRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  // A guest batch restored from an editor round trip needs the live queue to
  // load once beneath it; later reloads stay blocked while the batch runs.
  const initialLoadRef = useRef(true);
  const streamLogIdRef = useRef<{ key: string; id: string } | null>(null);
  const cardActionVersionRef = useRef(0);
  // One-step undo: the latest grade this pane wrote, and the restored card it
  // should show after an undo (the server already made it the next item).
  const [lastGrade, setLastGrade] = useState<LastGrade | null>(null);
  const [forcedCardId, setForcedCardId] = useState<string | null>(null);
  // The optional Next card pause: when enabled, a rating leaves the graded
  // card's back on screen (with its statistics) until the learner presses
  // Next card. The next card's front is never hidden.
  const [nextCardEnabled, setNextCardEnabled] = useState(getReviewNextCard);
  const nextCardEnabledRef = useRef(nextCardEnabled);
  const displayKeyRef = useRef<string | null>(null);
  const nextCardRef = useRef<HTMLButtonElement | null>(null);
  const buryShortcutRef = useRef<() => void>(() => {});
  const editNoteShortcutRef = useRef<() => void>(() => {});
  const historyShortcutRef = useRef<() => void>(() => {});
  const typedInputRef = useRef<HTMLInputElement | null>(null);
  const itemRef = useRef<ReviewCardView | null>(null);
  // Escape on the question side abandons the repetition and returns to the
  // Overview; the answer side cancels back to the question side.
  const [decks, setDecks] = useState<DeckOut[]>([]);
  // The set that just completed. The queue reloads to the stream after a
  // session ends, so the end screen keeps the finished set's counts. The store
  // survives the pane being closed and reopened while the Overview is focused.
  const [completedSession, setCompletedSessionState] =
    useState<SessionStateOut | null>(() => readReviewCompletion());
  const setCompletedSession = useCallback(
    (next: SessionStateOut | null) => {
      setCompletedSessionState(next);
      writeReviewCompletion(next);
    },
    [],
  );

  // Review history peek: snapshots of cards graded in this run. Comparing never
  // writes a review log or touches the live card's surface; the card tools can
  // still edit the stored card.
  // The trail lives outside the pane so the Notes editor round trip, which
  // remounts this pane, does not clear it.
  const [historyTrail, setHistoryTrail] = useState<ReviewHistoryEntry[]>(() =>
    readReviewTrail(),
  );
  const historyTrailRef = useRef<ReviewHistoryEntry[]>(historyTrail);
  const [peekIndex, setPeekIndex] = useState<number | null>(null);
  const peekIndexRef = useRef<number | null>(null);
  // The trail entry id the peek is showing. Indexes shift when another pane
  // pushes, caps, or removes entries, so the id is the stable identity.
  const peekEntryIdRef = useRef<string | null>(null);
  const peekActionBusyRef = useRef(false);
  // A shell overlay (Quick Find or Quick Add) floats over this pane; its clock
  // and shortcuts wait until it closes. The snapshot is separate from peek's
  // so both can nest.
  const [overlayOpen, setOverlayOpen] = useState(false);
  const overlayHoldsRef = useRef<Set<ReviewOverlay>>(new Set());
  const overlayClockRef = useRef<PeekClockSnapshot | null>(null);
  const [peekSide, setPeekSide] = useState<PeekSide>("back");
  const peekSideRef = useRef<PeekSide>("back");
  const peekClockRef = useRef<PeekClockSnapshot | null>(null);
  const peekCardKeyRef = useRef<string | null>(null);
  const peekArticleRef = useRef<HTMLElement | null>(null);
  const peekReturnFocusRef = useRef<HTMLElement | null>(null);
  const presetOptionsRef = useRef<PresetOptionsOut | null>(null);
  const peeking = peekIndex !== null && historyTrail[peekIndex] !== undefined;
  const peekEntry =
    peeking && peekIndex !== null ? historyTrail[peekIndex] ?? null : null;
  const peekCardId = peekEntry?.card.cardId ?? null;
  const peekNoteId = peekEntry?.card.content.note_id ?? null;

  // A guest batch is a sessionless layer over the held live card. It never
  // mutates `state`, `stream`, `adHocRef`, `completedSession`, or the live
  // queue; the snapshot below restores the surface, clock, and scroll on exit.
  // A Notes-editor round trip remounts this pane, so the open batch (and the
  // live surface it holds) comes back from the editor-return record.
  const [guest, setGuest] = useState<GuestBatchState | null>(() => {
    const saved = editorReturn?.guest;
    return saved
      ? {
          mode: saved.mode,
          items: [...saved.items],
          index: saved.index,
          label: saved.label,
        }
      : null;
  });
  const guestRef = useRef<GuestBatchState | null>(guest);
  const [guestStarting, setGuestStarting] = useState(false);
  const guestStartingRef = useRef(false);
  const guestEpochRef = useRef(0);
  // One `review.guestBatchEnded` per start attempt, even when a start is
  // aborted while an Escape or End action already closed it.
  const guestSettledRef = useRef(editorReturn?.guest == null);
  const guestSurfaceRef = useRef<GuestSurfaceSnapshot | null>(
    editorReturn?.guest?.surface
      ? {
          ...editorReturn.guest.surface,
          selectedOptionIds: [...editorReturn.guest.surface.selectedOptionIds],
          typedInputs: { ...editorReturn.guest.surface.typedInputs },
        }
      : null,
  );
  const guestClockRef = useRef<PeekClockSnapshot | null>(
    editorReturn?.guest?.clock ?? null,
  );
  const guestSkippedRef = useRef(editorReturn?.guest?.skipped ?? 0);
  const guestRestoreScrollRef = useRef<number | null>(
    editorReturn?.guest?.surface?.scrollTop ?? null,
  );
  const noteIdsGradedRef = useRef<Set<string>>(
    new Set(editorReturn?.guest?.gradedNoteIds ?? []),
  );
  const [guestLimitPrompt, setGuestLimitPrompt] = useState<number | null>(null);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  // Grades in the current live run. The shared trail is app-session wide, so
  // the end screen and "completed" state cannot read its length.
  const [reviewedInRun, setReviewedInRun] = useState(0);
  const guestItem = guest ? guestCurrentItem(guest) : null;

  // The trail keeps only the rendered snapshot, so the controls on a past card
  // load its stored flag, suspension, burial, importance, retention, and note.
  useEffect(() => {
    if (!peekCardId) {
      peekNoteRef.current = null;
      setPeekState(null);
      return;
    }
    let cancelled = false;
    setPeekStateLoading(true);
    setPeekPropertiesOpen(false);
    void Promise.all([
      peekNoteId
        ? client.getNote(peekNoteId).catch(() => null)
        : Promise.resolve(null),
      client.getCardFlag(peekCardId).catch(() => ({ flag: 0 })),
      client.getCardBurial(peekCardId).catch(() => ({ buried: false })),
      client.getCardSuspension(peekCardId).catch(() => ({ suspended: false })),
      client.getCardImportance(peekCardId).catch(() => null),
      client.getCardRetention(peekCardId).catch(() => null),
    ]).then(
      ([noteResult, flagResult, burialResult, suspensionResult, importance, retention]) => {
        if (cancelled) {
          return;
        }
        peekNoteRef.current = noteResult;
        setPeekState({
          note: noteResult,
          flag: flagResult.flag,
          buried: burialResult.buried,
          suspended: suspensionResult.suspended,
          importance,
          retention,
        });
      },
    ).finally(() => {
      if (!cancelled) {
        setPeekStateLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, peekCardId, peekNoteId]);

  function commitTrail(next: ReviewHistoryEntry[]) {
    historyTrailRef.current = next;
    writeReviewTrail(next);
    setHistoryTrail(next);
  }

  // The trail is one app-session store shared by every Review pane and Quick
  // Find. Keeping the pane subscribed means another writer's entry or a Clear
  // history is visible to the arrows without remounting or reloading.
  useEffect(() => {
    return subscribeReviewTrail(() => {
      const next = [...getReviewTrailSnapshot()];
      historyTrailRef.current = next;
      const currentId = peekEntryIdRef.current;
      if (currentId !== null) {
        const found = next.findIndex((entry) => entry.id === currentId);
        if (found === -1) {
          // The peeked review aged out of the trail (cap, undo, delete).
          setHistoryTrail(next);
          exitPeekRef.current({ restoreFocus: false });
          return;
        }
        if (found !== peekIndexRef.current) {
          peekIndexRef.current = found;
          setPeekIndex(found);
        }
      }
      setHistoryTrail(next);
    });
  }, []);


  function commitPeekIndex(next: number | null) {
    peekIndexRef.current = next;
    peekEntryIdRef.current =
      next === null ? null : historyTrailRef.current[next]?.id ?? null;
    setPeekIndex(next);
  }

  function commitPeekSide(next: PeekSide) {
    peekSideRef.current = next;
    setPeekSide(next);
  }

  /**
   * Put a past-card comparison back after a Notes-editor round trip. The live
   * card and its surface are restored by the caller; this layer only reopens
   * the same trail entry with its side and held clock snapshot.
   */
  function restorePeekFromEditorReturn(
    peek: ReviewEditorPeek | null,
    displayKey: string,
  ): void {
    if (peek === null) {
      return;
    }
    const index = historyTrailRef.current.findIndex(
      (entry) => entry.id === peek.entryId,
    );
    if (index === -1) {
      return;
    }
    peekClockRef.current = peek.clock ? { ...peek.clock } : null;
    peekCardKeyRef.current = displayKey;
    commitPeekSide(peek.side);
    commitPeekIndex(index);
  }

  /**
   * Return from a past card. Peek time is removed from the live clock, unless
   * the surface is being reset anyway (summary, scope change, card change).
   */
  const exitPeek = useCallback(
    (options: { restoreTimer?: boolean; restoreFocus?: boolean } = {}) => {
      if (peekIndexRef.current === null) {
        return;
      }
      if (options.restoreTimer !== false) {
        const snapshot = peekClockRef.current;
        if (snapshot) {
          const restored = restorePeekClock(snapshot, {
            now: Date.now(),
            stopTimerOnAnswer:
              presetOptionsRef.current?.stop_timer_on_answer ?? false,
            revealed: revealedRef.current,
          });
          shownAtRef.current = restored.shownAt;
          frozenMsRef.current = restored.frozenMs;
          setTimerFrozenMs(restored.frozenMs);
          setTimerEpoch((value) => value + 1);
        }
      }
      peekClockRef.current = null;
      peekCardKeyRef.current = null;
      commitPeekIndex(null);
      setPeekFlagOpen(false);
      setPeekActionsOpen(false);
      setPeekPropertiesOpen(false);
      setPeekPropertiesInitialFocus(null);
      if (options.restoreFocus !== false) {
        const opener = peekReturnFocusRef.current;
        peekReturnFocusRef.current = null;
        const doc = reviewRootRef.current?.ownerDocument ?? document;
        if (
          opener?.isConnected &&
          opener !== doc.body &&
          opener !== doc.documentElement
        ) {
          opener.focus({ preventScroll: true });
        } else {
          reviewRootRef.current?.focus({ preventScroll: true });
        }
      }
    },
    [],
  );
  const exitPeekRef = useRef(exitPeek);
  exitPeekRef.current = exitPeek;

  // If the shared trail shrinks or clears while a past card is on screen (the
  // jump list's Clear history, or another pane), return to the live card.
  useEffect(() => {
    if (
      peekIndexRef.current !== null &&
      peekIndexRef.current >= historyTrail.length
    ) {
      // The past card is gone (another pane's Clear or undo shrank the shared
      // trail), so the live clock resumes instead of staying peek-frozen.
      exitPeek({ restoreFocus: false });
    }
  }, [exitPeek, historyTrail.length]);

  function startPeek(index: number) {
    if (index < 0 || index >= historyTrailRef.current.length) {
      return;
    }
    setFlagOpen(false);
    setActionsOpen(false);
    setPropertiesOpen(false);
    setPropertiesInitialFocus(null);
    if (peekIndexRef.current !== null) {
      commitPeekIndex(index);
      return;
    }
    const focused = document.activeElement;
    peekReturnFocusRef.current =
      focused instanceof HTMLElement ? focused : null;
    const snapshot = freezePeekClock({
      shownAt: shownAtRef.current,
      frozenMs: frozenMsRef.current,
      now: Date.now(),
    });
    peekClockRef.current = snapshot;
    if (snapshot.wasRunning) {
      const frozen = Math.max(0, snapshot.startedAt - snapshot.shownAt);
      frozenMsRef.current = frozen;
      setTimerFrozenMs(frozen);
      setTimerEpoch((value) => value + 1);
    }
    commitPeekSide("back");
    peekCardKeyRef.current = displayKeyRef.current;
    commitPeekIndex(index);
  }

  function stepPeek(direction: HistoryDirection) {
    // A peek mutation is in flight; switching entries now would let its result
    // land on the wrong card. Pending property loads are cancelled by the
    // load effect when the peeked entry changes.
    if (peekActionBusyRef.current) {
      return;
    }
    const current = peekIndexRef.current;
    const next = stepHistoryIndex(
      current,
      historyTrailRef.current.length,
      direction,
    );
    if (next === current) {
      return;
    }
    if (next === null) {
      exitPeek();
      return;
    }
    if (current === null) {
      startPeek(next);
      return;
    }
    commitPeekIndex(next);
  }
  const stepPeekRef = useRef(stepPeek);
  stepPeekRef.current = stepPeek;

  // Leaving a scope, queue, session, or Cram run no longer clears the
  // app-session trail; it only drops the past card that pointed into the
  // previous view.
  function resetReviewHistory() {
    exitPeek({ restoreTimer: false, restoreFocus: false });
  }
  const resetReviewHistoryRef = useRef(resetReviewHistory);
  resetReviewHistoryRef.current = resetReviewHistory;

  const wasPeekingRef = useRef(false);
  useEffect(() => {
    if (peeking && !wasPeekingRef.current) {
      peekArticleRef.current?.focus({ preventScroll: true });
    }
    wasPeekingRef.current = peeking;
    if (peeking) {
      setHeaderExpanded(false);
    }
  }, [peeking]);

  /**
   * Drop the card restored from the Notes-editor round trip. The learner has
   * advanced, so the server queue owns the surface again.
   */
  const clearReturnedCard = useCallback(() => {
    surfaceRestoreRef.current = null;
    setReturnedCard(null);
    clearReviewEditorReturn(instance.id);
  }, [instance.id]);

  const clearGradeFeedback = useCallback(() => {
    if (gradeFeedbackTimerRef.current !== null) {
      window.clearTimeout(gradeFeedbackTimerRef.current);
      gradeFeedbackTimerRef.current = null;
    }
    if (gradeFeedbackRef.current !== null) {
      gradeFeedbackRef.current = null;
      setGradeFeedback(null);
    }
  }, []);

  const clearGradeFeedbackRef = useRef(clearGradeFeedback);
  clearGradeFeedbackRef.current = clearGradeFeedback;

  /**
   * Start the brief grade confirmation. Every process behind the grade keeps
   * running; the returned deadline is the earliest time the next card may be
   * shown. A delay of 0 returns the current instant and shows nothing.
   */
  const beginGradeFeedback = useCallback((rating: number): number => {
    const delay = getGradeFeedbackDelay();
    const startedAt = Date.now();
    if (gradeFeedbackTimerRef.current !== null) {
      window.clearTimeout(gradeFeedbackTimerRef.current);
      gradeFeedbackTimerRef.current = null;
    }
    if (delay <= 0) {
      gradeFeedbackRef.current = null;
      setGradeFeedback(null);
      return startedAt;
    }
    gradeFeedbackRef.current = { rating };
    setGradeFeedback({ rating });
    gradeFeedbackTimerRef.current = window.setTimeout(() => {
      gradeFeedbackTimerRef.current = null;
      gradeFeedbackRef.current = null;
      setGradeFeedback(null);
    }, delay);
    return startedAt + delay;
  }, []);

  /** Wait out the confirmation delay, then clear the highlight. */
  const settleGradeFeedback = useCallback(
    async (deadline: number): Promise<void> => {
      await waitUntilDeadline(deadline);
      clearGradeFeedback();
    },
    [clearGradeFeedback],
  );

  useEffect(
    () => () => {
      if (gradeFeedbackTimerRef.current !== null) {
        window.clearTimeout(gradeFeedbackTimerRef.current);
        gradeFeedbackTimerRef.current = null;
      }
    },
    [],
  );

  const load = useCallback(
    async (options?: {
      notBefore?: number;
      beforeCommit?: () => void;
    }): Promise<ReviewStreamOut | null> => {
    // A guest batch holds the live queue; reloading it would move the held
    // card, session, and clock out from under the layer. The first load after
    // a Notes-editor round trip still runs: the batch was restored onto a
    // freshly mounted pane, so the live queue beneath it must load once.
    if (
      guestStartingRef.current ||
      (guestRef.current !== null && !initialLoadRef.current)
    ) {
      return null;
    }
    const seq = ++loadSeqRef.current;
    try {
      const adHocRequest = adHocRef.current;
      if (adHocRequest) {
        if (adHocRequest.mode === "cram" && cramLoadedRef.current) {
          return cramOriginalRef.current;
        }
        const [active, queue] = await Promise.all([
          client.getActiveSession(),
          client.getAdHocReviewQueue(reviewQueueBody(adHocRequest)),
        ]);
        adHocHadSessionRef.current = Boolean(
          active && active.session.status === "active",
        );
        if (seq !== loadSeqRef.current) {
          return null;
        }
        if (options?.notBefore !== undefined) {
          await waitUntilDeadline(options.notBefore);
          if (seq !== loadSeqRef.current) {
            return null;
          }
          clearGradeFeedbackRef.current();
        }
        options?.beforeCommit?.();
        setRevealed(false);
        setState(null);
        setStream(queue);
        setDeckScope({
          deckId: adHocRequest.scope.deck_ids?.[0] ?? null,
          label: adHocRequest.label,
        });
        if (adHocRequest.mode === "cram") {
          cramLoadedRef.current = true;
          cramOriginalRef.current = queue;
          cramGradedIdsRef.current = new Set();
        }
        adHocHadItemsRef.current = queue.items.length > 0;
        setError(null);
        return queue;
      }
      const scope = getReviewScope();
      const [active, queue] = await Promise.all([
        client.getActiveSession(),
        client.getReviewQueue({ deckId: scope.deckId, limit: 10 }),
      ]);
      if (seq !== loadSeqRef.current) {
        return null;
      }
      if (options?.notBefore !== undefined) {
        await waitUntilDeadline(options.notBefore);
        if (seq !== loadSeqRef.current) {
          return null;
        }
        clearGradeFeedbackRef.current();
      }
      options?.beforeCommit?.();
      if (active && active.session.status === "active") {
        setRevealed(false);
        setState(active);
        setStream(null);
      } else {
        setRevealed(false);
        setState(null);
        setStream(queue);
        setDeckScope(scope);
      }
      setError(null);
      return null;
    } catch (caught) {
      if (seq === loadSeqRef.current) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load the review queue.",
        );
      }
      return null;
    } finally {
      if (seq === loadSeqRef.current) {
        initialLoadRef.current = false;
        setLoading(false);
      }
    }
  }, [client]);

  const clearAdHoc = useCallback(() => {
    resetReviewHistoryRef.current();
    setReviewedInRun(0);
    adHocRef.current = null;
    setAdHoc(null);
    setCramPractice(null);
    cramLoadedRef.current = false;
    cramOriginalRef.current = null;
    cramGradedIdsRef.current = new Set();
    pendingCramCardIdRef.current = null;
    adHocHadItemsRef.current = false;
    adHocHadSessionRef.current = false;
    pendingAdvanceRef.current = null;
    setPendingAdvance(null);
    clearReturnedCard();
  }, [clearReturnedCard]);

  const exitAdHoc = useCallback(() => {
    clearAdHoc();
    void load();
  }, [clearAdHoc, load]);

  const applyAdHocRequest = useCallback(
    (request: AdHocReviewRequest) => {
      // A guest layer holds the surface the request is about to replace; give
      // the held live card, clock, and scroll back before mutating it.
      if (guestRef.current !== null || guestStartingRef.current) {
        finishGuestBatchRef.current();
      }
      resetReviewHistoryRef.current();
      setReviewedInRun(0);
      clearPendingAdHocReview();
      adHocRef.current = request;
      setAdHoc(request);
      setCramPractice(null);
      cramLoadedRef.current = false;
      cramOriginalRef.current = null;
      cramGradedIdsRef.current = new Set();
      pendingCramCardIdRef.current = null;
      adHocHadItemsRef.current = false;
      adHocHadSessionRef.current = false;
      setCompletedSession(null);
      clearReturnedCard();
      void load();
    },
    [clearReturnedCard, load],
  );

  /** Emit the end event exactly once for the current start attempt. */
  function emitGuestBatchEndedOnce() {
    if (guestSettledRef.current) {
      return;
    }
    guestSettledRef.current = true;
    events.emit("review.guestBatchEnded", { panelId: instance.id });
  }

  /** Restore the held live clock once, whether a guest batch started or not. */
  function restoreGuestClock(revealed: boolean) {
    const snapshot = guestClockRef.current;
    guestClockRef.current = null;
    if (!snapshot) {
      return;
    }
    const restored = restorePeekClock(snapshot, {
      now: Date.now(),
      stopTimerOnAnswer: presetOptionsRef.current?.stop_timer_on_answer ?? false,
      revealed,
    });
    shownAtRef.current = restored.shownAt;
    frozenMsRef.current = restored.frozenMs;
    setTimerFrozenMs(restored.frozenMs);
    setTimerEpoch((value) => value + 1);
  }

  /**
   * Load the chosen mode's authoritative queue for the requested cards and
   * start a guest batch over the held live surface. "auto" resolves through
   * the Standard -> Forced -> Cram ladder for one card, and defensively falls
   * back to Standard for a multi-card or unresolved request.
   */
  async function beginGuestBatch(request: GuestBatchRequest) {
    if (guestRef.current !== null || guestStartingRef.current) {
      // Quick Find can be opened during a batch; a second confirmed selection
      // must not be dropped silently.
      events.emit("status.hint", {
        text: "Finish the current guest batch before starting another.",
      });
      return;
    }
    guestSettledRef.current = false;
    if (pendingAdvanceRef.current !== null) {
      // A grade is written and waiting on Next card; finish it first.
      events.emit("status.hint", {
        text: "Finish the current card before starting guest review.",
      });
      emitGuestBatchEndedOnce();
      return;
    }
    guestStartingRef.current = true;
    setGuestStarting(true);
    // The one-step undo now belongs to the guest layer; a live grade from
    // before the batch must not be undone through the live queue path while
    // the guest card is on screen.
    setLastGrade(null);
    // Invalidate any live queue load already in flight: it must not resolve
    // and overwrite the held live queue while the guest layer runs.
    loadSeqRef.current += 1;
    setGuestLimitPrompt(null);
    setGuestNotice(null);
    guestEpochRef.current += 1;
    const epoch = guestEpochRef.current;

    // Take the overlay clock before the close event can restore it. A snapshot
    // taken while peeking is useless (it froze an already-frozen clock), so
    // exit peek with its normal timer restore and freeze fresh.
    const wasPeeking = peekIndexRef.current !== null;
    const overlaySnapshot = overlayClockRef.current;
    overlayClockRef.current = null;
    exitPeekRef.current({ restoreFocus: false });
    if (!wasPeeking && overlaySnapshot) {
      guestClockRef.current = overlaySnapshot;
    } else {
      const snapshot = freezePeekClock({
        shownAt: shownAtRef.current,
        frozenMs: frozenMsRef.current,
        now: Date.now(),
      });
      guestClockRef.current = snapshot;
      if (snapshot.wasRunning) {
        frozenMsRef.current = Math.max(
          0,
          snapshot.startedAt - snapshot.shownAt,
        );
        setTimerFrozenMs(frozenMsRef.current);
        setTimerEpoch((value) => value + 1);
      }
    }

    const liveCardId = itemRef.current?.cardId ?? null;
    const savedSurface: GuestSurfaceSnapshot = {
      displayKey: displayKeyRef.current,
      cardId: liveCardId,
      returnedCard,
      revealed: revealedRef.current,
      selectedOptionIds: [...selectedOptionIds],
      typedInput,
      typedInputs: { ...typedInputs },
      presentation,
      servedPresentation: servedPresentationRef.current,
      scrollTop: cardBodyElement?.scrollTop ?? 0,
      stopTimerOnAnswer: presetOptionsRef.current?.stop_timer_on_answer ?? false,
    };
    // The editor-return restore must not overwrite the surface we restore.
    surfaceRestoreRef.current = null;

    const cardIds = [...new Set(request.cardIds)].slice(0, 100);
    try {
      let mode: GuestMode;
      if (request.mode === "auto") {
        if (cardIds.length === 1) {
          const cardId = cardIds[0]!;
          const [standard, forced, cram] = await Promise.all([
            client.getAdHocReviewQueue({
              mode: "standard",
              scope: adHocCardScope([cardId]),
            }),
            client.getAdHocReviewQueue({
              mode: "forced",
              scope: adHocCardScope([cardId]),
            }),
            client.getAdHocReviewQueue({
              mode: "cram",
              scope: adHocCardScope([cardId]),
            }),
          ]);
          if (epoch !== guestEpochRef.current) {
            restoreGuestClock(savedSurface.revealed);
            emitGuestBatchEndedOnce();
            return;
          }
          const serves = (queue: ReviewStreamOut) =>
            queue.items.some((item) => item.card_id === cardId);
          mode =
            resolveSingleCardMode({
              standard: serves(standard),
              forced: serves(forced),
              cram: serves(cram),
            }) ?? "standard";
        } else {
          mode = "standard";
        }
      } else {
        mode = request.mode;
      }

      const queue = await client.getAdHocReviewQueue({
        mode,
        scope: adHocCardScope(cardIds),
      });
      if (epoch !== guestEpochRef.current) {
        restoreGuestClock(savedSurface.revealed);
        emitGuestBatchEndedOnce();
        return;
      }
      const items = guestItems(cardIds, queue).filter(
        (entry) => entry.card_id !== liveCardId,
      );
      const started = startGuestBatchState(
        items,
        mode,
        request.label ?? null,
      );
      if (started === null) {
        const skipped = cardIds.length;
        restoreGuestClock(savedSurface.revealed);
        guestStartingRef.current = false;
        setGuestStarting(false);
        setGuestNotice(
          skipped > 0
            ? `No cards were available for guest review (${skipped} skipped).`
            : "No cards were available for guest review.",
        );
        emitGuestBatchEndedOnce();
        return;
      }
      guestSkippedRef.current = new Set(cardIds).size - items.length;
      noteIdsGradedRef.current = new Set();
      guestSurfaceRef.current = savedSurface;
      guestRef.current = started;
      setGuest(started);
      // Quick Find closed without restoring its opener when Review had to be
      // opened or focused; give the batch's first question its keyboard focus.
      setFocusEpoch((value) => value + 1);
    } catch (caught) {
      if (epoch !== guestEpochRef.current) {
        // An Escape/End already closed the starting layer; do not re-report.
        emitGuestBatchEndedOnce();
        return;
      }
      restoreGuestClock(savedSurface.revealed);
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not start guest review.",
      );
      emitGuestBatchEndedOnce();
    } finally {
      // An aborted start must not leave the pane stuck in "starting", which
      // would block later batches and suppress the Quick Find clock restore A
      // committed batch stops "starting" too: the guest ref now owns the
      // guards.
      guestStartingRef.current = false;
      setGuestStarting(false);
    }
  }
  const beginGuestBatchRef = useRef(beginGuestBatch);
  beginGuestBatchRef.current = beginGuestBatch;

  function finishAdHocQueue(queue: ReviewStreamOut | null) {
    const request = adHocRef.current;
    if (!request || !queue) {
      return;
    }
    const hadItems = adHocHadItemsRef.current;
    const hadSession = adHocHadSessionRef.current;
    if (
      shouldReturnToSession(request, queue.items.length, hadItems, hadSession)
    ) {
      clearAdHoc();
      void load();
      return;
    }
    adHocHadItemsRef.current = queue.items.length > 0;
  }

  useEffect(() => {
    void load();
    // A session or scope change outside this pane ends the graded pause: the
    // queue the pause was holding is no longer the one the server serves.
    const reload = () => {
      // The live queue the guest layer held is being replaced; restore it
      // before the new scope/session state takes over.
      if (guestRef.current !== null || guestStartingRef.current) {
        finishGuestBatchRef.current();
      }
      resetReviewHistoryRef.current();
      setReviewedInRun(0);
      if (pendingAdvanceRef.current !== null) {
        pendingAdvanceRef.current = null;
        setPendingAdvance(null);
        setRevealed(false);
      }
      clearReturnedCard();
      void load();
    };
    const clearAndReload = () => {
      // Finish the guest layer before clearAdHoc mutates the live request.
      if (guestRef.current !== null || guestStartingRef.current) {
        finishGuestBatchRef.current();
      }
      clearAdHoc();
      setCompletedSession(null);
      reload();
    };
    const offs = [
      events.on("session.started", clearAndReload),
      events.on("session.paused", reload),
      events.on("session.ended", reload),
      events.on("session.deleted", reload),
      events.on("session.restored", reload),
      events.on("review.scopeRequested", clearAndReload),
      events.on("review.requested", clearAndReload),
      events.on("review.adHocRequested", applyAdHocRequest),
      // The Overview's Review-ahead control changed the set's queue.
      events.on("review.queueChanged", () => {
        if (
          overlayHoldsRef.current.size === 0 &&
          pendingAdvanceRef.current === null
        ) {
          void load();
        }
      }),
      // A card action taken during the graded pause must not pull the queue
      // out from under the card on screen; the pause owns the transition.
      // Quick Add's refresh and this pane's own card edits are ignored: the
      // action already updated the card locally, and reloading could reorder
      // the stream (importance sorts it) and swap the card on screen.
      events.on("cards.changed", (payload) => {
        if (
          payload.source === "capture" ||
          (payload.source === "review" && payload.panelId === instance.id) ||
          overlayHoldsRef.current.size > 0
        ) {
          return;
        }
        if (pendingAdvanceRef.current === null) {
          void load();
        }
      }),
      events.on("library.changed", () => {
        if (
          overlayHoldsRef.current.size === 0 &&
          pendingAdvanceRef.current === null
        ) {
          void load();
        }
      }),
      events.on("review.repetitionRestartRequested", ({ panelId }) => {
        if (panelId === instance.id) {
          restartRepetitionRef.current();
        }
      }),
      // Deck options opened from the card menu returns there on close.
      events.on("review.deckOptionsClosed", ({ panelId }) => {
        if (panelId !== instance.id || !deckOptionsFromActionsRef.current) {
          return;
        }
        deckOptionsFromActionsRef.current = false;
        setActionsReturnTab("deck");
        setActionsOpen(true);
      }),
      events.on(
        "review.presentationRequested",
        ({ panelId, mode: nextMode }) => {
          if (panelId === instance.id) {
            setPresentationMode(nextMode);
          }
        },
      ),
      events.on("review.returnToLiveRequested", ({ panelId }) => {
        if (panelId === instance.id) {
          exitPeekRef.current();
        }
      }),
      // A detached pane's keys must bind to the popout window; re-run the
      // key effects on the window it now lives in.
      events.on("pane.moved", ({ panelId }) => {
        if (panelId === instance.id) {
          setDocumentEpoch((value) => value + 1);
        }
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [
    applyAdHocRequest,
    clearAdHoc,
    clearReturnedCard,
    events,
    instance.id,
    load,
  ]);

  // The request can arrive before this panel is mounted; take it on mount.
  useEffect(() => {
    const pending = takePendingAdHocReview();
    if (pending) {
      pendingAdHocTookRef.current = true;
      applyAdHocRequest(pending);
    }
  }, [applyAdHocRequest]);

  // A guest request is ID-only and may arrive before Review is mounted. The
  // pending store is destructive, so exactly one of these paths consumes it.
  useEffect(() => {
    return events.on("review.guestBatchRequested", (payload) => {
      if (payload.panelId !== instance.id) {
        return;
      }
      if (loading) {
        // The handoff always leaves a pending request; the mount/focus path
        // takes it once the live surface has loaded.
        return;
      }
      const pending = takePendingGuestBatch();
      const request: GuestBatchRequest = pending ?? {
        cardIds: [...payload.cardIds],
        mode: payload.mode,
        ...(payload.label ? { label: payload.label } : {}),
      };
      void beginGuestBatchRef.current(request);
    });
  }, [events, instance.id, loading]);

  // Quick Find had no target pane id and asked the shell to focus Review. The
  // pane may already be mounted, so the mount take below never runs; consume
  // the pending request here instead. The mount take still covers the case
  // where this event arrived before the pane's effects were attached.
  useEffect(() => {
    return events.on("review.focusRequested", () => {
      if (loading) {
        return;
      }
      const pending = takePendingGuestBatch();
      if (pending) {
        void beginGuestBatchRef.current(pending);
      }
    });
  }, [events, loading]);

  useEffect(() => {
    if (loading) {
      return;
    }
    const pending = takePendingGuestBatch();
    if (pending) {
      void beginGuestBatchRef.current(pending);
    }
  }, [loading]);

  // Restore the card (and graded pause) that was on screen when the Notes
  // editor opened. The record is consumed once, after the first load, so the
  // edited card does not lose its place to the server's already-moved queue.
  useEffect(() => {
    if (!editorReturn || returnAppliedRef.current || loading) {
      return;
    }
    returnAppliedRef.current = true;
    takeReviewEditorReturn(instance.id);
    if (pendingAdHocTookRef.current) {
      // A new ad-hoc request arrived while the editor was open; it owns the
      // queue now.
      return;
    }
    // A guest batch owns the surface, so the live queue's head is irrelevant:
    // put the batch cursor back on the edited card with its saved side, input,
    // and clock. The live queue loaded underneath for when the batch ends.
    if (editorReturn.guest) {
      const storedGuestCard =
        editorReturn.guest.items[editorReturn.guest.index];
      const guestCard = storedGuestCard
        ? fromStreamItem(storedGuestCard)
        : editorReturn.item;
      setReturnedCard({
        item: guestCard,
        displayKey: editorReturn.displayKey,
      });
      surfaceRestoreRef.current = {
        key: editorReturn.displayKey,
        revealed: editorReturn.revealed,
        selectedOptionIds: editorReturn.selectedOptionIds,
        typedInput: editorReturn.typedInput,
        typedInputs: editorReturn.typedInputs,
        presentation: editorReturn.presentation,
        frozenMs: editorReturn.frozenMs,
      };
      restorePeekFromEditorReturn(
        editorReturn.peek,
        editorReturn.displayKey,
      );
      // The batch snapshot predates the edit, so refresh the edited card's
      // content in both the surface and the batch cursor.
      const cardId = guestCard.cardId;
      void client
        .getReviewCardContent(cardId)
        .then((content) => {
          setReturnedCard((current) =>
            current !== null && current.item.cardId === cardId
              ? { ...current, item: { ...current.item, content } }
              : current,
          );
          const batch = guestRef.current;
          if (batch === null) {
            return;
          }
          const items = batch.items.map((entry) =>
            entry.card_id === cardId ? { ...entry, content } : entry,
          );
          const updated = { ...batch, items };
          guestRef.current = updated;
          setGuest(updated);
        })
        .catch(() => {
          // Keep the snapshot; the edit itself is already saved on the server.
        });
      return;
    }
    const plan = planReviewEditorReturn(editorReturn, state, stream);
    if (!plan) {
      // The queue or session moved on while the editor was open; the freshly
      // loaded state owns the surface, and a seeded pause must not linger.
      if (pendingAdvanceRef.current !== null) {
        pendingAdvanceRef.current = null;
        setPendingAdvance(null);
      }
      return;
    }
    setReturnedCard({ item: plan.item, displayKey: plan.displayKey });
    pendingAdvanceRef.current = plan.pending;
    setPendingAdvance(plan.pending);
    if (adHocRef.current?.mode === "cram") {
      // Cram keeps its queue locally; the graded cards must stay out of it.
      setStream((current) =>
        current ? streamWithoutCards(current, cramGradedIdsRef.current) : current,
      );
      if (plan.pending) {
        pendingCramCardIdRef.current = plan.item.cardId;
      }
    }
    surfaceRestoreRef.current = {
      key: plan.displayKey,
      revealed: editorReturn.revealed,
      selectedOptionIds: editorReturn.selectedOptionIds,
      typedInput: editorReturn.typedInput,
      typedInputs: editorReturn.typedInputs,
      presentation: editorReturn.presentation,
      frozenMs: editorReturn.frozenMs,
    };
    restorePeekFromEditorReturn(editorReturn.peek, plan.displayKey);
    if (!plan.needsContent) {
      return;
    }
    const cardId = plan.item.cardId;
    void client
      .getReviewCardContent(cardId)
      .then((content) => {
        setReturnedCard((current) =>
          current !== null && current.item.cardId === cardId
            ? { ...current, item: { ...current.item, content } }
            : current,
        );
      })
      .catch(() => {
        // Keep the snapshot; the edit itself is already saved on the server.
      });
  }, [client, editorReturn, instance.id, loading, state, stream]);

  // Settings changes reach an open Theater window without reopening it.
  useEffect(
    () =>
      subscribeReviewTheaterPreferences(() =>
        setTheaterPreferences(getReviewTheaterPreferences()),
      ),
    [],
  );

  // The grading color style is independent of the color theme and follows the
  // profile setting live.
  useEffect(
    () =>
      subscribeGradingButtonStyle(() =>
        setGradingStyle(getGradingButtonStyle()),
      ),
    [],
  );

  // Closing Focus/Theater can orphan focus (the floating window's close button
  // disappears). Put it back on the Review surface so Escape and the card keys
  // keep working.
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
    const root = reviewRootRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    const focused = owner.activeElement;
    if (!(focused instanceof Node) || !root.contains(focused)) {
      root.focus({ preventScroll: true });
    }
  }, [active, presentationMode]);

  // Opening Review from the sidebar leaves focus on that button, so the card
  // keys would be ignored. Move focus onto the card surface unless a modal, a
  // text field, or a control already inside Review owns it. Mirrors the
  // Overview's focus-on-activate effect.
  useEffect(() => {
    if (!active || presentationMode !== "normal") {
      return;
    }
    const root = reviewRootRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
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
  }, [active, presentationMode]);

  useEffect(() => {
    let cancelled = false;
    void client
      .listDecks()
      .then((list) => {
        if (!cancelled) {
          setDecks(list);
        }
      })
      .catch(() => {
        // A missing deck list only shortens scope labels.
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const forcedSessionItem = forcedItem(state?.items, forcedCardId);
  const forcedStreamItem = forcedItem(stream?.items, forcedCardId);
  const sessionItem = forcedSessionItem ?? currentSessionItem(state);
  const streamItem = forcedStreamItem ?? streamFirstItem(stream);
  const mode: "session" | "stream" =
    state?.session.status === "active" ? "session" : "stream";

  // A shell overlay (Quick Find or Quick Add) freezes this card's clock and
  // auto-advance while it is open. The interval is removed when the last
  // overlay closes, so the next grade's duration excludes the pause.
  useEffect(() => {
    const offOpen = events.on(
      "review.overlayOpened",
      ({ panelId, overlay }) => {
        if (panelId !== instance.id) {
          return;
        }
        const holds = overlayHoldsRef.current;
        if (holds.has(overlay)) {
          return;
        }
        holds.add(overlay);
        if (holds.size > 1) {
          setOverlayOpen(true);
          return;
        }
        if (guestStartingRef.current || guestRef.current !== null) {
          // The guest layer owns the frozen clock; an overlay cannot refreeze it.
          setOverlayOpen(true);
          return;
        }
        const snapshot = freezePeekClock({
          shownAt: shownAtRef.current,
          frozenMs: frozenMsRef.current,
          now: Date.now(),
        });
        overlayClockRef.current = snapshot;
        if (snapshot.wasRunning) {
          frozenMsRef.current = Math.max(
            0,
            snapshot.startedAt - snapshot.shownAt,
          );
          setTimerFrozenMs(frozenMsRef.current);
          setTimerEpoch((value) => value + 1);
        }
        setOverlayOpen(true);
      },
    );
    const offClose = events.on(
      "review.overlayClosed",
      ({ panelId, overlay }) => {
        if (panelId !== instance.id) {
          return;
        }
        const holds = overlayHoldsRef.current;
        if (!holds.delete(overlay)) {
          return;
        }
        if (holds.size > 0) {
          return;
        }
        setOverlayOpen(false);
        if (guestStartingRef.current || guestRef.current !== null) {
          // The guest layer owns (or is about to take) the frozen clock; the
          // close event must not restore it and must leave the snapshot intact.
          return;
        }
        const snapshot = overlayClockRef.current;
        overlayClockRef.current = null;
        if (snapshot) {
          const restored = restorePeekClock(snapshot, {
            now: Date.now(),
            stopTimerOnAnswer:
              presetOptionsRef.current?.stop_timer_on_answer ?? false,
            revealed: revealedRef.current,
          });
          shownAtRef.current = restored.shownAt;
          frozenMsRef.current = restored.frozenMs;
          setTimerFrozenMs(restored.frozenMs);
          setTimerEpoch((value) => value + 1);
        }
      },
    );
    return () => {
      offOpen();
      offClose();
    };
  }, [events, instance.id]);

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

  // A running session owns the pane; a completion left by a finished set must
  // not hide its card.
  useEffect(() => {
    if (state?.session.status === "active" && completedSession !== null) {
      setCompletedSession(null);
    }
  }, [completedSession, setCompletedSession, state?.session.status]);

  // A guest card owns the surface while the batch runs; otherwise the editor
  // return, the session, and the stream take their usual precedence.
  const item: ReviewCardView | null = guestItem
    ? fromStreamItem(guestItem)
    : returnedCard?.item ??
      (completedSession !== null
        ? null
        : mode === "session" && sessionItem
          ? fromSessionItem(sessionItem)
          : streamItem
            ? fromStreamItem(streamItem)
            : null);
  const pronounce = usePronounce(item?.cardId ?? null);
  const sessionId = mode === "session" && state ? state.session.session_id : null;
  // A guest card is sessionless; its presentation must never attach to the
  // held live session.
  const presentationSessionId = guest ? null : sessionId;

  /**
   * Capture the card on screen as the trail entry for the grade that is being
   * left behind. Called only from grade-transition paths, never from a render.
   */
  function pushCurrentGrade(
    id: string,
    rating: number,
    source: PeekHistorySource,
    entrySessionId: string | null,
    registerMode: ReviewRegisterMode = null,
    guest = false,
  ) {
    if (!item) {
      return;
    }
    const entry = buildHistoryEntry({
      id,
      card: item,
      rating,
      presentation,
      selectedOptionIds,
      typedInput,
      typedInputs,
      sessionId: entrySessionId,
      source,
      mode: registerMode,
      guest,
    });
    commitTrail(pushHistoryEntry(historyTrailRef.current, entry));
  }

  // Starting a different session retires the previous grade's undo.
  useEffect(() => {
    const activeId =
      state?.session.status === "active" ? state.session.session_id : null;
    setLastGrade((current) => nextUndo(current, activeId));
  }, [state]);
  const cardId = item?.cardId ?? null;
  // Quick Find refuses to grade the card already on screen; publish the live
  // card for the shell without exposing panel state.
  useEffect(() => {
    setReviewLiveCard(instance.id, cardId);
    return () => setReviewLiveCard(instance.id, null);
  }, [cardId, instance.id]);
  // An open history window follows whatever this pane is displaying, including
  // a peeked past card. The shell event carries the pane id, so the window
  // stays bound to the pane that opened it.
  const shownCardId = peekEntry?.card.cardId ?? cardId;
  const shownCardLabel =
    peekEntry?.card.content.question ?? item?.content.question ?? null;
  useEffect(() => {
    events.emit("review.cardShown", {
      panelId: instance.id,
      cardId: shownCardId,
      cardLabel: shownCardLabel,
    });
  }, [events, instance.id, shownCardId, shownCardLabel]);
  const noteId = item?.content.note_id ?? null;
  const propertiesOverlayOpen =
    propertiesOpen ||
    peekPropertiesOpen ||
    flagOpen ||
    peekFlagOpen ||
    actionsOpen ||
    peekActionsOpen ||
    noteTypePickerTarget !== null ||
    deckPickerOpen ||
    newDeckOpen ||
    pendingTypeChange !== null ||
    pendingDeckChange !== null;
  const isMultipleChoice = item?.content.kind === "multiple_choice";
  const occlusion = occlusionViewFromContent(item?.content.occlusion);
  const isImageOcclusion = occlusion !== null;
  const frontSegments = item?.content.front_segments ?? [];
  const answerSegments = item?.content.answer_segments ?? [];
  const mcFreeRecall =
    Boolean(isMultipleChoice) &&
    !frontSegments.some((segment) => segment.kind === "choices");
  const multiSelect =
    isMultipleChoice &&
    item !== null &&
    selectionModeFor(item.content) === "multiple";
  const orderedOptions = useMemo(() => {
    if (!presentation) {
      return [];
    }
    return [...presentation.options].sort(
      (left, right) => left.display_position - right.display_position,
    );
  }, [presentation]);
  const choiceRows = useMemo<ChoiceRow[]>(
    () =>
      orderedOptions.map((option, index) => ({
        key: option.option_id,
        text: option.text,
        letter: `${String.fromCharCode(97 + index)})`,
        isCorrect:
          presentation?.answered_at !== null &&
          presentation?.answered_at !== undefined
            ? option.is_correct
            : null,
        selected:
          option.selected || selectedOptionIds.includes(option.option_id),
      })),
    [orderedOptions, presentation?.answered_at, selectedOptionIds],
  );
  const correctAnswersText = useMemo(() => {
    if (!presentation || presentation.answered_at === null) {
      return "";
    }
    return formatCorrectAnswers(
      orderedOptions.flatMap((option, index) =>
        option.is_correct ? [String.fromCharCode(97 + index)] : [],
      ),
    );
  }, [orderedOptions, presentation]);
  // The assistant's get_current_card tool reads this live subject. Publish it
  // only while this pane is showing the card, and never store it on a chat turn.
  const scopeOwner = useMemo(() => Symbol("review-card-subject"), []);
  const reviewCardSubject = useMemo<ReviewCardSubject | null>(() => {
    // Dockview can leave a visible Review pane unfocused (for example after
    // clicking the assistant sidebar), so the visible card is published
    // regardless of `active`; only a past-card peek hides it.
    if (!item || peeking) {
      return null;
    }
    const presented =
      presentation && presentation.card_id === item.cardId
        ? presentation
        : null;
    const options = (presented ? orderedOptions : item.content.options).map(
      (option) => option.text,
    );
    const answered =
      presented?.answered_at !== null && presented?.answered_at !== undefined;
    const correctOptions =
      item.content.kind === "multiple_choice" && answered
        ? orderedOptions
            .filter((option) => option.is_correct)
            .map((option) => option.text)
        : [];
    return {
      noteId: item.content.note_id,
      cardId: item.cardId,
      deckId: note?.deck_id ?? null,
      kind: item.content.kind,
      label: `${item.content.note_type_name} · ${item.content.template_name}`,
      question: htmlToText(presented?.question ?? item.content.question),
      answer:
        item.content.kind === "multiple_choice"
          ? correctOptions.join(" / ")
          : htmlToText(item.content.answer),
      options,
      answerRevealed:
        item.content.kind === "multiple_choice" ? answered || revealed : revealed,
    };
  }, [
    item?.cardId,
    item?.content.note_id,
    item?.content.kind,
    item?.content.question,
    item?.content.answer,
    item?.content.note_type_name,
    item?.content.template_name,
    item?.content.options,
    note?.deck_id,
    orderedOptions,
    peeking,
    presentation,
    revealed,
  ]);

  useEffect(() => {
    if (!reviewCardSubject) {
      clearReviewCardSubject(scopeOwner);
      return;
    }
    setReviewCardSubject(scopeOwner, reviewCardSubject);
    return () => clearReviewCardSubject(scopeOwner);
  }, [reviewCardSubject, scopeOwner]);

  const inlineTypeSegments = useMemo(() => {
    const unique = new Map<
      string,
      { text: string; modifiers: string[] }
    >();
    for (const segment of [...frontSegments, ...answerSegments]) {
      if (segment.kind !== "type") {
        continue;
      }
      const key = typeSegmentKey(segment.modifiers, segment.text);
      if (!unique.has(key)) {
        unique.set(key, {
          text: segment.text,
          modifiers: segment.modifiers,
        });
      }
    }
    return [...unique.entries()].map(([key, value]) => ({ key, ...value }));
  }, [answerSegments, frontSegments]);
  const hasInlineType = inlineTypeSegments.length > 0;
  const typedAnswer =
    !isMultipleChoice &&
    !hasInlineType &&
    item?.content.answer_mode === "typed";
  const typedCorrect = typedAnswer
    ? typedAnswerMatches(
        typedInput,
        item?.content.typed_answer ?? item?.content.answer ?? "",
      )
    : null;
  const inlineTypedCorrect = useCallback(
    (key: string): boolean | null => {
      const segment = inlineTypeSegments.find((entry) => entry.key === key);
      if (!segment) {
        return null;
      }
      return typedSegmentMatches(
        typedInputs[key] ?? "",
        segment.text,
        segment.modifiers,
      );
    },
    [inlineTypeSegments, typedInputs],
  );
  const changeTypedInput = useCallback((key: string, value: string) => {
    setTypedInputs((current) => ({ ...current, [key]: value }));
  }, []);
  const cardCss = useMemo(
    () =>
      scopedCardCss(
        item?.content.css ?? "",
        item?.content.kind,
        styles.cardScope,
      ),
    [item?.content.css, item?.content.kind],
  );
  const displayKey =
    guest && guestItem
      ? guestDisplayKey(guestItem, guest.mode)
      : returnedCard?.displayKey ??
        (mode === "session" && sessionItem && state
          ? sessionDisplayKey(state.session.session_id, sessionItem)
          : streamItem
            ? streamDisplayKey(streamItem)
            : null);

  // A viewer belongs to the card surface it was opened from. Reveal and peek
  // side flips keep the same surface; a card or peek-entry change does not.
  const imageViewerSurfaceKey =
    peeking && peekEntry
      ? `peek:${peekEntry.id}`
      : displayKey !== null
        ? `live:${displayKey}`
        : null;

  useLayoutEffect(() => {
    setImageViewer(null);
  }, [imageViewerSurfaceKey]);

  // The viewer matches the Review surface. On a Standard/Focus/Theater change,
  // re-measure before paint and let the fitKey remount it at the new size.
  const imageViewerOpen = imageViewer !== null;
  useLayoutEffect(() => {
    if (!imageViewerOpen) {
      return;
    }
    const root = reviewRootRef.current;
    if (root === null) {
      return;
    }
    const surfaceSize = reviewSurfaceImageViewerSize(
      root.getBoundingClientRect(),
    );
    setImageViewer((current) => {
      if (current === null || current.fitKey === surfacePresentation) {
        return current;
      }
      return { ...current, surfaceSize, fitKey: surfacePresentation };
    });
  }, [imageViewerOpen, surfacePresentation]);

  useEffect(() => {
    if (active === false) {
      setImageViewer(null);
    }
  }, [active]);

  const shownKeyRef = useRef<string | null>(null);

  // A change notice describes the card that was on screen when it was made.
  useEffect(() => {
    setChangeNotice(null);
  }, [displayKey]);

  nextCardEnabledRef.current = nextCardEnabled;
  displayKeyRef.current = displayKey;
  itemRef.current = item;
  // The shell's global Ctrl/Cmd+L only focuses Review while a repetition is on
  // screen; publish that so it never resets the queue under the card.
  useEffect(() => {
    setReviewLive(item !== null);
    return () => setReviewLive(false);
  }, [item]);
  propertiesOverlayOpenRef.current = propertiesOverlayOpen;
  revealedRef.current = revealed;
  pendingAdvanceRef.current = pendingAdvance;
  presetOptionsRef.current = presetOptions;
  historyTrailRef.current = historyTrail;
  peekIndexRef.current = peekIndex;
  peekSideRef.current = peekSide;
  const paused = pendingAdvance !== null;

  const applyFreshShownCard = useCallback(
    (cardId: string, fresh: SessionCardContentOut): void => {
      const shown = itemRef.current;
      const key = displayKeyRef.current;
      if (shown === null || shown.cardId !== cardId || key === null) {
        return;
      }
      if (guestRef.current !== null) {
        const batch = guestRef.current;
        const items = batch.items.map((entry) =>
          entry.card_id === cardId ? { ...entry, content: fresh } : entry,
        );
        const updatedBatch = { ...batch, items };
        guestRef.current = updatedBatch;
        setGuest(updatedBatch);
      }
      setReturnedCard({
        item: { ...shown, content: fresh },
        displayKey: key,
      });
    },
    [],
  );

  const inlineEditKey = (
    scope: "live" | "peek",
    cardId: string,
    noteId: string,
  ): string => `${scope}|${cardId}|${noteId}`;

  const applyNoteFieldsLocally = useCallback(
    (
      scope: "live" | "peek",
      noteId: string,
      fields: Record<string, string>,
    ): void => {
      if (scope === "live" || noteRef.current?.note_id === noteId) {
        const current = noteRef.current;
        if (current !== null && current.note_id === noteId) {
          const next = { ...current, fields };
          noteRef.current = next;
          setNote(next);
        }
      }
      if (scope === "peek" && peekNoteRef.current?.note_id === noteId) {
        const current = peekNoteRef.current;
        const next = { ...current, fields };
        peekNoteRef.current = next;
        setPeekState((state) =>
          state !== null && state.note?.note_id === noteId
            ? { ...state, note: next }
            : state,
        );
      }
    },
    [],
  );

  const flushReviewInlineEdit = useCallback(
    async (key: string): Promise<void> => {
      const state = inlinePersistRef.current.get(key);
      if (!state || state.saving || state.pendingFields === null) {
        return;
      }
      state.saving = true;
      try {
        while (state.pendingFields !== null) {
          const pendingFields = state.pendingFields;
          state.pendingFields = null;
          try {
            const updated = await client.updateNote(state.noteId, {
              fields: pendingFields,
              change_importance: false,
            });
            state.confirmedFields = updated.fields;
            if (state.pendingFields !== null) {
              continue;
            }
            applyNoteFieldsLocally(state.scope, state.noteId, updated.fields);
            let fresh: SessionCardContentOut | null = null;
            try {
              fresh = await client.getReviewCardContent(state.cardId);
            } catch {
              fresh = null;
            }
            if (fresh === null || state.pendingFields !== null) {
              continue;
            }
            replaceReviewTrailCardContent(state.cardId, fresh);
            if (state.scope === "live") {
              applyFreshShownCard(state.cardId, fresh);
            } else {
              const shown = itemRef.current;
              if (shown !== null && shown.content.note_id === state.noteId) {
                if (shown.cardId === state.cardId) {
                  applyFreshShownCard(state.cardId, fresh);
                } else {
                  try {
                    const liveFresh = await client.getReviewCardContent(
                      shown.cardId,
                    );
                    if (state.pendingFields === null) {
                      applyFreshShownCard(shown.cardId, liveFresh);
                    }
                  } catch {
                    // The trail already shows the edit; the live card can wait.
                  }
                }
              }
            }
          } catch (caught) {
            state.pendingFields = null;
            inlineHistoryRef.current.get(key)?.clear();
            applyNoteFieldsLocally(
              state.scope,
              state.noteId,
              state.confirmedFields,
            );
            try {
              const rollback = await client.getReviewCardContent(state.cardId);
              replaceReviewTrailCardContent(state.cardId, rollback);
              applyFreshShownCard(state.cardId, rollback);
            } catch {
              // Keep the error visible; the next load reconciles content.
            }
            setError(
              caught instanceof Error
                ? caught.message
                : "Could not save the card text.",
            );
            break;
          }
        }
      } finally {
        state.saving = false;
      }
    },
    [applyFreshShownCard, applyNoteFieldsLocally, client],
  );

  const applyReviewInlineEdit = useCallback(
    (args: {
      scope: "live" | "peek";
      cardId: string;
      noteId: string;
      field: string;
      value: string;
      kind: InlineEditKind;
      renderedBefore?: string;
      renderedAfter?: string;
      caretBefore?: number;
      caretAfter?: number;
    }): boolean => {
      const currentNote =
        args.scope === "live" ? noteRef.current : peekNoteRef.current;
      if (currentNote === null || currentNote.note_id !== args.noteId) {
        return false;
      }
      const beforeValue = currentNote.fields[args.field] ?? "";
      if (beforeValue === args.value) {
        return false;
      }
      const key = inlineEditKey(args.scope, args.cardId, args.noteId);
      let history = inlineHistoryRef.current.get(key);
      if (history === undefined) {
        history = new InlineEditHistory();
        inlineHistoryRef.current.set(key, history);
      }
      history.push({
        kind: args.kind,
        field: args.field,
        before: beforeValue,
        after: args.value,
        renderedBefore: args.renderedBefore,
        renderedAfter: args.renderedAfter,
        caretBefore: args.caretBefore,
        caretAfter: args.caretAfter,
      });
      let state = inlinePersistRef.current.get(key);
      if (state === undefined) {
        state = {
          scope: args.scope,
          cardId: args.cardId,
          noteId: args.noteId,
          pendingFields: null,
          confirmedFields: currentNote.fields,
          saving: false,
        };
        inlinePersistRef.current.set(key, state);
      }
      const nextFields = { ...currentNote.fields, [args.field]: args.value };
      state.pendingFields = nextFields;
      applyNoteFieldsLocally(args.scope, args.noteId, nextFields);
      void flushReviewInlineEdit(key);
      return true;
    },
    [applyNoteFieldsLocally, flushReviewInlineEdit],
  );

  const undoReviewInlineEdit = useCallback(
    (
      scope: "live" | "peek",
      cardId: string,
      noteId: string,
      content: string,
      redo: boolean,
    ): CaretHistoryRestore | null => {
      const currentNote = scope === "live" ? noteRef.current : peekNoteRef.current;
      if (currentNote === null || currentNote.note_id !== noteId) {
        return null;
      }
      const key = inlineEditKey(scope, cardId, noteId);
      const history = inlineHistoryRef.current.get(key);
      if (history === undefined) {
        return null;
      }
      const entry = redo ? history.redo() : history.undo();
      if (entry === null || entry.field === undefined) {
        return null;
      }
      const nextValue = redo ? entry.after : entry.before;
      let state = inlinePersistRef.current.get(key);
      if (state === undefined) {
        state = {
          scope,
          cardId,
          noteId,
          pendingFields: null,
          confirmedFields: currentNote.fields,
          saving: false,
        };
        inlinePersistRef.current.set(key, state);
      }
      const nextFields = {
        ...currentNote.fields,
        [entry.field]: nextValue,
      };
      state.pendingFields = nextFields;
      applyNoteFieldsLocally(scope, noteId, nextFields);
      void flushReviewInlineEdit(key);
      const expectedCurrent = redo ? entry.renderedBefore : entry.renderedAfter;
      const nextRendered = redo ? entry.renderedAfter : entry.renderedBefore;
      return {
        content:
          nextRendered !== undefined && expectedCurrent === content
            ? nextRendered
            : null,
        offset: redo ? (entry.caretAfter ?? null) : (entry.caretBefore ?? null),
      };
    },
    [applyNoteFieldsLocally, flushReviewInlineEdit],
  );

  const openSelectionMenu = useCallback(
    (request: CardMarkdownSelectionMenuRequest): boolean => {
      const prepared = normalizeQuickNoteSelection(request.text);
      if (prepared.text === "") {
        return false;
      }
      setCaretMenu(null);
      setSelectionMenu({
        x: request.rect.left,
        y: request.rect.bottom,
        selection: prepared,
        formatting: {
          active: request.active,
          busy: false,
          apply: request.apply,
          replace: request.replace,
        },
      });
      return true;
    },
    [],
  );

  const openCaretMenu = useCallback(
    (request: CardMarkdownCaretRequest): boolean => {
      setSelectionMenu(null);
      setCaretMenu({
        x: request.x,
        y: request.y,
        busy: false,
        target: request.target,
      });
      return true;
    },
    [],
  );

  const openSelectionContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (isIgnoredPronunciationTarget(event.target)) {
        return;
      }
      const selection = cardSelection(event.currentTarget);
      if (selection === null) {
        return;
      }
      const prepared = normalizeQuickNoteSelection(selection.text);
      if (prepared.text === "") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setCaretMenu(null);
      setSelectionMenu({
        x: selection.rect.left,
        y: selection.rect.bottom,
        selection: prepared,
      });
    },
    [],
  );

  const cardFormatting = useMemo<CardMarkdownFormatting | undefined>(() => {
    if (noteId === null) {
      return undefined;
    }
    const targetNoteId = noteId;
    return {
      resolve: ({ content, start, end }) => {
        const currentNote = noteRef.current;
        if (
          currentNote === null ||
          currentNote.note_id !== targetNoteId ||
          locateNoteFieldSelection(currentNote.fields, content, {
            start,
            end,
          }) === null
        ) {
          return null;
        }
        const cardId = itemRef.current?.cardId ?? null;
        if (cardId === null) {
          return null;
        }
        return {
          apply: (format, active) => {
            const current = noteRef.current;
            if (current === null || current.note_id !== targetNoteId) {
              return Promise.resolve();
            }
            const result = applyNoteFieldFormat(
              current.fields,
              content,
              { start, end },
              format,
              active,
            );
            if (result === null) {
              return Promise.resolve();
            }
            applyReviewInlineEdit({
              scope: "live",
              cardId,
              noteId: targetNoteId,
              field: result.field,
              value: result.value,
              kind: "format",
              renderedBefore: content,
              renderedAfter:
                applyInlineFormat(content, { start, end }, format, active) ??
                undefined,
            });
            return Promise.resolve();
          },
          replace: (text) => {
            const current = noteRef.current;
            if (current === null || current.note_id !== targetNoteId) {
              return Promise.resolve();
            }
            const result = replaceNoteFieldSelection(
              current.fields,
              content,
              { start, end },
              text,
            );
            if (result === null) {
              return Promise.resolve();
            }
            applyReviewInlineEdit({
              scope: "live",
              cardId,
              noteId: targetNoteId,
              field: result.field,
              value: result.value,
              kind: "replace",
              renderedBefore: content,
              renderedAfter:
                replaceInlineSelection(content, { start, end }, text) ??
                undefined,
            });
            return Promise.resolve();
          },
        };
      },
      resolveCaret: ({ content, offset }) => {
        const currentNote = noteRef.current;
        if (
          currentNote === null ||
          currentNote.note_id !== targetNoteId ||
          locateNoteFieldCaret(currentNote.fields, content, offset) === null
        ) {
          return null;
        }
        const cardId = itemRef.current?.cardId ?? null;
        if (cardId === null) {
          return null;
        }
        const insert = (kind: InlineEditKind, text: string): boolean => {
          const nextContent = insertInlineText(content, offset, text);
          if (nextContent === null) {
            return false;
          }
          const current = noteRef.current;
          if (current === null || current.note_id !== targetNoteId) {
            return false;
          }
          const result = insertNoteFieldText(
            current.fields,
            content,
            offset,
            text,
          );
          if (result === null) {
            return false;
          }
          return applyReviewInlineEdit({
            scope: "live",
            cardId,
            noteId: targetNoteId,
            field: result.field,
            value: result.value,
            kind,
            renderedBefore: content,
            renderedAfter: nextContent,
            caretBefore: offset,
            caretAfter: offset + text.length,
          });
        };
        const remove = (
          kind: InlineEditKind,
          range: SourceRange,
        ): boolean => {
          const nextContent = deleteInlineRange(content, range);
          if (nextContent === null) {
            return false;
          }
          const current = noteRef.current;
          if (current === null || current.note_id !== targetNoteId) {
            return false;
          }
          const result = deleteNoteFieldRange(current.fields, content, range);
          if (result === null) {
            return false;
          }
          return applyReviewInlineEdit({
            scope: "live",
            cardId,
            noteId: targetNoteId,
            field: result.field,
            value: result.value,
            kind,
            renderedBefore: content,
            renderedAfter: nextContent,
            caretBefore: offset,
            caretAfter: caretOffsetAfterDelete(
              offset,
              range.start,
              range.end,
            ),
          });
        };
        return {
          insert: (text) => insert("insert", text),
          type: (text) => insert("type", text),
          delete: (range, direction = "backspace") =>
            remove(direction, range),
          deleteWord: (range) => remove("word", range),
          undo: () =>
            undoReviewInlineEdit(
              "live",
              cardId,
              targetNoteId,
              content,
              false,
            ),
          redo: () =>
            undoReviewInlineEdit(
              "live",
              cardId,
              targetNoteId,
              content,
              true,
            ),
        };
      },
      onSelectionContextMenu: openSelectionMenu,
      onCaretRequest: openCaretMenu,
      caretLayerZIndex: REVIEW_MENU_Z,
    };
  }, [
    applyReviewInlineEdit,
    noteId,
    openCaretMenu,
    openSelectionMenu,
    undoReviewInlineEdit,
  ]);

  const peekCardFormatting = useMemo<CardMarkdownFormatting | undefined>(() => {
    if (peekNoteId === null || peekCardId === null) {
      return undefined;
    }
    const targetNoteId = peekNoteId;
    const targetCardId = peekCardId;
    return {
      resolve: ({ content, start, end }) => {
        const currentNote = peekNoteRef.current;
        if (
          currentNote === null ||
          currentNote.note_id !== targetNoteId ||
          locateNoteFieldSelection(currentNote.fields, content, {
            start,
            end,
          }) === null
        ) {
          return null;
        }
        return {
          apply: (format, active) => {
            const current = peekNoteRef.current;
            if (current === null || current.note_id !== targetNoteId) {
              return Promise.resolve();
            }
            const result = applyNoteFieldFormat(
              current.fields,
              content,
              { start, end },
              format,
              active,
            );
            if (result === null) {
              return Promise.resolve();
            }
            applyReviewInlineEdit({
              scope: "peek",
              cardId: targetCardId,
              noteId: targetNoteId,
              field: result.field,
              value: result.value,
              kind: "format",
              renderedBefore: content,
              renderedAfter:
                applyInlineFormat(content, { start, end }, format, active) ??
                undefined,
            });
            return Promise.resolve();
          },
          replace: (text) => {
            const current = peekNoteRef.current;
            if (current === null || current.note_id !== targetNoteId) {
              return Promise.resolve();
            }
            const result = replaceNoteFieldSelection(
              current.fields,
              content,
              { start, end },
              text,
            );
            if (result === null) {
              return Promise.resolve();
            }
            applyReviewInlineEdit({
              scope: "peek",
              cardId: targetCardId,
              noteId: targetNoteId,
              field: result.field,
              value: result.value,
              kind: "replace",
              renderedBefore: content,
              renderedAfter:
                replaceInlineSelection(content, { start, end }, text) ??
                undefined,
            });
            return Promise.resolve();
          },
        };
      },
      resolveCaret: ({ content, offset }) => {
        const currentNote = peekNoteRef.current;
        if (
          currentNote === null ||
          currentNote.note_id !== targetNoteId ||
          locateNoteFieldCaret(currentNote.fields, content, offset) === null
        ) {
          return null;
        }
        const insert = (kind: InlineEditKind, text: string): boolean => {
          const nextContent = insertInlineText(content, offset, text);
          if (nextContent === null) {
            return false;
          }
          const current = peekNoteRef.current;
          if (current === null || current.note_id !== targetNoteId) {
            return false;
          }
          const result = insertNoteFieldText(
            current.fields,
            content,
            offset,
            text,
          );
          if (result === null) {
            return false;
          }
          return applyReviewInlineEdit({
            scope: "peek",
            cardId: targetCardId,
            noteId: targetNoteId,
            field: result.field,
            value: result.value,
            kind,
            renderedBefore: content,
            renderedAfter: nextContent,
            caretBefore: offset,
            caretAfter: offset + text.length,
          });
        };
        const remove = (
          kind: InlineEditKind,
          range: SourceRange,
        ): boolean => {
          const nextContent = deleteInlineRange(content, range);
          if (nextContent === null) {
            return false;
          }
          const current = peekNoteRef.current;
          if (current === null || current.note_id !== targetNoteId) {
            return false;
          }
          const result = deleteNoteFieldRange(current.fields, content, range);
          if (result === null) {
            return false;
          }
          return applyReviewInlineEdit({
            scope: "peek",
            cardId: targetCardId,
            noteId: targetNoteId,
            field: result.field,
            value: result.value,
            kind,
            renderedBefore: content,
            renderedAfter: nextContent,
            caretBefore: offset,
            caretAfter: caretOffsetAfterDelete(
              offset,
              range.start,
              range.end,
            ),
          });
        };
        return {
          insert: (text) => insert("insert", text),
          type: (text) => insert("type", text),
          delete: (range, direction = "backspace") =>
            remove(direction, range),
          deleteWord: (range) => remove("word", range),
          undo: () =>
            undoReviewInlineEdit(
              "peek",
              targetCardId,
              targetNoteId,
              content,
              false,
            ),
          redo: () =>
            undoReviewInlineEdit(
              "peek",
              targetCardId,
              targetNoteId,
              content,
              true,
            ),
        };
      },
      onSelectionContextMenu: openSelectionMenu,
      onCaretRequest: openCaretMenu,
      caretLayerZIndex: REVIEW_MENU_Z,
    };
  }, [
    applyReviewInlineEdit,
    openCaretMenu,
    openSelectionMenu,
    peekCardId,
    peekNoteId,
    undoReviewInlineEdit,
  ]);

  const inlineCardFormatting =
    item === null || isImageOcclusion ? undefined : cardFormatting;
  const peekInlineFormatting =
    peekEntry === null ||
    occlusionViewFromContent(peekEntry.card.content.occlusion) !== null
      ? undefined
      : peekCardFormatting;

  // A live card change or another pane taking focus replaces the past card;
  // leave it without shifting the new card's fresh clock.
  useEffect(() => {
    if (
      peekIndexRef.current !== null &&
      peekCardKeyRef.current !== displayKey
    ) {
      exitPeek({ restoreTimer: false, restoreFocus: false });
    }
  }, [displayKey, exitPeek]);

  useEffect(() => {
    if (active === false && peekIndexRef.current !== null) {
      exitPeek({ restoreTimer: false, restoreFocus: false });
    }
  }, [active, exitPeek]);

  /**
   * Put the card surface back on a question side with a fresh clock: cleared
   * typed input, multiple-choice selection and reminder, and a re-served
   * recognition presentation (its recorded answer cannot be undone).
   */
  const resetCardSurface = useCallback(() => {
    setRevealed(false);
    setReminder(null);
    setSelectedOptionIds([]);
    setTypedInput("");
    setTypedInputs({});
    setPresentation(null);
    servedPresentationRef.current = null;
    setPresentationEpoch((value) => value + 1);
    frozenMsRef.current = null;
    setTimerFrozenMs(null);
    shownAtRef.current = Date.now();
    setTimerEpoch((value) => value + 1);
    setFocusEpoch((value) => value + 1);
  }, []);

  /**
   * End the guest layer: restore the exact held live surface, clock, and
   * scroll, emit the end event once, and show a dismissible summary. The live
   * queue, session, stream, and ad-hoc request are never touched.
   */
  function finishGuestBatch() {
    const current = guestRef.current;
    if (current === null && !guestStartingRef.current) {
      return;
    }
    // A batch aborted while it was still loading never showed a card.
    const aborted = current === null;
    // The End batch button can fire while a past card is on screen. Leave that
    // layer without restoring its clock: the guest snapshot is authoritative.
    exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
    // A guest grade waiting on Next card joins the trail now; its card was
    // already written and the pause simply ends with the batch.
    const held = pendingAdvanceRef.current;
    if (current && held) {
      pushCurrentGrade(
        held.entryId,
        held.rating,
        guestHistorySource(current.mode),
        null,
        current.mode,
        true,
      );
      pendingAdvanceRef.current = null;
      setPendingAdvance(null);
    }
    const skipped = guestSkippedRef.current;
    // A held pause still points at the graded card; it is not remaining work.
    const remaining = current
      ? Math.max(0, current.items.length - current.index - (held ? 1 : 0))
      : 0;
    const saved = guestSurfaceRef.current;
    guestSurfaceRef.current = null;
    guestEpochRef.current += 1;
    guestRef.current = null;
    guestStartingRef.current = false;
    setGuest(null);
    setGuestStarting(false);
    setGuestLimitPrompt(null);
    setBusy(false);
    if (saved) {
      // Point the card-change effect at the restored key before it runs, so it
      // does not wipe the surface we are about to put back.
      shownKeyRef.current = saved.displayKey;
      activeCardIdRef.current = saved.cardId;
      setReturnedCard(saved.returnedCard);
      setRevealed(saved.revealed);
      setSelectedOptionIds([...saved.selectedOptionIds]);
      setTypedInput(saved.typedInput);
      setTypedInputs({ ...saved.typedInputs });
      setPresentation(saved.presentation);
      servedPresentationRef.current = saved.servedPresentation;
      guestRestoreScrollRef.current = saved.scrollTop;
    }
    const clock = guestClockRef.current;
    guestClockRef.current = null;
    if (clock) {
      const restored = restorePeekClock(clock, {
        now: Date.now(),
        stopTimerOnAnswer: saved?.stopTimerOnAnswer ?? false,
        revealed: saved?.revealed ?? false,
      });
      shownAtRef.current = restored.shownAt;
      frozenMsRef.current = restored.frozenMs;
      setTimerFrozenMs(restored.frozenMs);
    }
    setTimerEpoch((value) => value + 1);
    setFocusEpoch((value) => value + 1);
    const parts: string[] = [];
    if (skipped > 0) {
      parts.push(`${skipped} skipped`);
    }
    if (remaining > 0) {
      parts.push(`${remaining} remaining`);
    }
    setGuestNotice(
      aborted
        ? "Guest review cancelled."
        : parts.length > 0
          ? `Guest review ended · ${parts.join(" · ")}`
          : "Guest review complete.",
    );
    emitGuestBatchEndedOnce();
  }
  const finishGuestBatchRef = useRef(finishGuestBatch);
  finishGuestBatchRef.current = finishGuestBatch;

  /**
   * Move to the next guest card. A card whose note was already graded is
   * re-probed against the current mode's queue first, so an auto-buried or
   * deleted sibling is skipped and summarized.
   */
  async function advanceGuestAfterGrade(notBefore?: number) {
    const epoch = guestEpochRef.current;
    let current = guestRef.current;
    if (current === null) {
      return;
    }
    let next = guestAdvance(current);
    while (next !== null) {
      const candidate = guestCurrentItem(next);
      if (candidate === null) {
        break;
      }
      if (!noteIdsGradedRef.current.has(candidate.content.note_id)) {
        break;
      }
      try {
        const queue = await client.getAdHocReviewQueue({
          mode: next.mode,
          scope: adHocCardScope([candidate.card_id]),
        });
        if (epoch !== guestEpochRef.current) {
          return;
        }
        if (!queue.items.some((item) => item.card_id === candidate.card_id)) {
          guestSkippedRef.current += 1;
          next = guestAdvance(next);
          continue;
        }
      } catch {
        if (epoch !== guestEpochRef.current) {
          return;
        }
        // A failed probe is not proof the card is blocked; trust the loaded
        // queue and present it. Only a successful probe that omits it skips.
        break;
      }
      break;
    }
    if (epoch !== guestEpochRef.current) {
      return;
    }
    if (notBefore !== undefined) {
      await waitUntilDeadline(notBefore);
      if (epoch !== guestEpochRef.current) {
        return;
      }
      clearGradeFeedbackRef.current();
    }
    if (next === null) {
      // Move the cursor past the last graded card so the summary does not
      // report it as remaining.
      guestRef.current = { ...current, index: current.items.length };
      finishGuestBatchRef.current();
      return;
    }
    guestRef.current = next;
    setGuest(next);
    setGuestLimitPrompt(null);
  }

  // Restore the held card body's scroll after the guest layer gives the live
  // card back. The layout effect runs after the live content is painted.
  useLayoutEffect(() => {
    if (guest !== null || guestStarting) {
      return;
    }
    const top = guestRestoreScrollRef.current;
    if (top === null) {
      return;
    }
    guestRestoreScrollRef.current = null;
    if (cardBodyElement) {
      cardBodyElement.scrollTop = top;
    }
  }, [cardBodyElement, guest, guestStarting]);

  function cramAgain() {
    if (guestRef.current !== null || guestStartingRef.current) {
      return;
    }
    if (peekIndexRef.current !== null) {
      return;
    }
    resetReviewHistoryRef.current();
    setReviewedInRun(0);
    const original = cramOriginalRef.current;
    if (!original) {
      return;
    }
    cramGradedIdsRef.current = new Set();
    pendingCramCardIdRef.current = null;
    setCramPractice(null);
    setStream(original);
    resetCardSurface();
  }

  /**
   * Leave the graded card and show the next one. The queue update the server
   * already wrote is applied now, so the card just graded never gives way to a
   * transition screen.
   */
  async function resumeFromPause() {
    if (peekIndexRef.current !== null) {
      return;
    }
    const pending = pendingAdvanceRef.current;
    if (pending === null) {
      return;
    }
    const activeGuest = guestRef.current;
    if (activeGuest !== null) {
      // The held grade belongs to the guest card on screen; record it, then
      // advance the guest cursor. The live session/stream is never touched.
      pushCurrentGrade(
        pending.entryId,
        pending.rating,
        guestHistorySource(activeGuest.mode),
        null,
        activeGuest.mode,
        true,
      );
      pendingAdvanceRef.current = null;
      setPendingAdvance(null);
      setError(null);
      await advanceGuestAfterGrade();
      return;
    }
    const trailSessionId = pending.sessionState?.session.session_id ?? sessionId;
    const source: PeekHistorySource =
      adHocRef.current?.mode === "cram"
        ? "cram"
        : trailSessionId === null
          ? "stream"
          : "session";
    const registerMode: ReviewRegisterMode =
      trailSessionId !== null
        ? null
        : adHocRef.current?.mode === "cram"
          ? "cram"
          : adHocRef.current?.mode === "forced"
            ? "forced"
            : "standard";
    pushCurrentGrade(
      pending.entryId,
      pending.rating,
      source,
      trailSessionId,
      registerMode,
    );
    pendingAdvanceRef.current = null;
    setPendingAdvance(null);
    clearReturnedCard();
    setError(null);
    resetCardSurface();
    const cramCardId = pendingCramCardIdRef.current;
    pendingCramCardIdRef.current = null;
    if (adHocRef.current?.mode === "cram" && cramCardId !== null) {
      setCramPractice(null);
      setStream((current) =>
        current ? streamWithoutCard(current, cramCardId) : current,
      );
      return;
    }
    try {
      if (pending.sessionState) {
        setState(pending.sessionState);
        if (pending.ended) {
          // Keep the finished set for the end screen. Do not reload the
          // stream here: the end screen stands until the next study starts.
          setCompletedSession(pending.sessionState);
          events.emit("session.ended", {
            sessionId: pending.sessionState.session.session_id,
            status: pending.sessionState.session.status,
          });
        }
      } else {
        const queue = await load();
        finishAdHocQueue(queue);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load the next card.",
      );
    }
  }
  const resumeFromPauseRef = useRef(resumeFromPause);
  resumeFromPauseRef.current = resumeFromPause;

  /** Follow a Settings change while this panel is open. */
  const applyNextCardPreference = useCallback(() => {
    const enabled = getReviewNextCard();
    nextCardEnabledRef.current = enabled;
    setNextCardEnabled(enabled);
  }, []);

  useEffect(
    () => subscribeReviewNextCard(applyNextCardPreference),
    [applyNextCardPreference],
  );

  /**
   * Return the current card to its question side with a fresh clock after the
   * floating Deck Options window closes. A grade waiting on Next card counts
   * as a finished repetition, so the pause ends instead of re-opening a card
   * that was already rated.
   */
  const restartRepetition = useCallback(() => {
    exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
    setDeckOptionsOpen(false);
    if (pendingAdvanceRef.current !== null) {
      void resumeFromPauseRef.current();
      return;
    }
    setError(null);
    resetCardSurface();
    setPresetOptionsEpoch((value) => value + 1);
  }, [resetCardSurface]);
  restartRepetitionRef.current = restartRepetition;

  /**
   * Drop an unrated repetition. Nothing is written; the same card returns to
   * its question side with a fresh clock, cleared typed answer and selection,
   * and a re-served recognition presentation.
   */
  const cancelRepetition = useCallback(() => {
    exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
    setError(null);
    resetCardSurface();
  }, [resetCardSurface]);
  const cancelRepetitionRef = useRef(cancelRepetition);
  cancelRepetitionRef.current = cancelRepetition;

  /**
   * Leave Review for the Overview that describes this origin. The Overview is
   * re-scoped and remembers the scope it replaced (one-step Back); a scope it
   * cannot express (card selection, saved group, several decks) only focuses
   * the panel and lets the session block carry the details.
   */
  const returnToOverview = useCallback(() => {
    if (presentationMode !== "normal") {
      setPresentationMode("normal");
    }
    const sessionState = state ?? completedSession;
    const origin = adHoc
      ? { source: "adHoc" as const, adHoc }
      : sessionState
        ? { source: "session" as const, session: sessionState.session }
        : { source: "stream" as const, deckScope };
    const scope = overviewScopeForReview(origin);
    events.emit(
      "overview.scopeRequested",
      scope
        ? { ...scope, remember: true }
        : { ...getOverviewScope() },
    );
  }, [
    adHoc,
    completedSession,
    deckScope,
    events,
    presentationMode,
    state,
  ]);

  useEffect(() => {
    if (focusEpoch === 0) {
      return;
    }
    if (peekIndexRef.current !== null) {
      return;
    }
    if (pendingAdvanceRef.current !== null) {
      nextCardRef.current?.focus({ preventScroll: true });
      return;
    }
    if (typedAnswer && typedInputRef.current) {
      typedInputRef.current.focus({ preventScroll: true });
      return;
    }
    const answer = showAnswerRef.current;
    if (answer && !answer.disabled) {
      answer.focus({ preventScroll: true });
    } else {
      reviewRootRef.current?.focus({ preventScroll: true });
    }
  }, [focusEpoch, typedAnswer]);

  // Show answer unmounts the focused button, which leaves focus on the body or
  // the host element; keep it on the Review surface so review chords (Alt+B
  // and the rating keys) still resolve inside this pane. Focus the section,
  // not a rating button, so Space/Enter keep rating Good instead of activating
  // whichever button happened to be first.
  useEffect(() => {
    if (!active || paused || !revealed) {
      return;
    }
    const root = reviewRootRef.current;
    if (!root) {
      return;
    }
    const focused = root.ownerDocument.activeElement;
    if (focused !== null && root.contains(focused)) {
      return;
    }
    root.focus({ preventScroll: true });
  }, [active, paused, revealed]);

  // The card info dialog owns Escape first; the Review hierarchy must not
  // abandon the card behind it.
  // Escape on the question side returns to the pre-flight summary; on the
  // answer side it cancels the repetition back to the question side; after a
  // grade it leaves the pause for the summary, applying the queue the pause was
  // holding. It is active-pane only and lets overlays and the summary keep the
  // key.
  useEffect(() => {
    if (!active) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      if (
        event.defaultPrevented ||
        deckOptionsOpen ||
        rescheduleCard ||
        skipDialogCardId !== null ||
        propertiesOverlayOpenRef.current
      ) {
        return;
      }
      const currentRoot = reviewRootRef.current;
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!currentRoot || !targetNode) {
        return;
      }
      // A click on Show answer unmounts the focused button, so the document
      // body can be the target while the key still belongs to the card. In
      // Theater, the floating window's close button is part of this surface.
      const owner = currentRoot.ownerDocument;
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
      const current = itemRef.current;
      if (!current) {
        if (guestRef.current !== null || guestStartingRef.current) {
          // An empty live pane can still be starting a guest batch.
          event.preventDefault();
          finishGuestBatchRef.current();
          return;
        }
        if (presentationMode !== "normal") {
          event.preventDefault();
          setPresentationMode("normal");
          return;
        }
        event.preventDefault();
        returnToOverview();
        return;
      }
      if (busy || actionBusy) {
        return;
      }
      const context = {
        // The selection menu is portaled and may not have taken focus yet when
        // Escape arrives; keep the Review hierarchy from abandoning the card.
        overlayOpen: selectionMenu !== null,
        paused: pendingAdvanceRef.current !== null,
        revealed: revealedRef.current,
        peeking: peekIndexRef.current !== null,
        guest: guestRef.current !== null || guestStartingRef.current,
      };
      const action =
        presentationMode === "normal"
          ? escapeActionFor(context)
          : presentationEscapeActionFor(context);
      if (action === "none") {
        return;
      }
      event.preventDefault();
      if (action === "exit-peek") {
        // A past card is the innermost Escape layer.
        exitPeekRef.current();
        return;
      }
      if (action === "exit-guest") {
        // The guest grade already written stays; the layer simply ends.
        finishGuestBatchRef.current();
        return;
      }
      if (action === "exit-presentation") {
        setPresentationMode("normal");
        return;
      }
      if (pendingAdvanceRef.current !== null) {
        // The grade is already written; leaving the pause applies the queue it
        // held, exactly as Next card does, then goes to the Overview.
        void resumeFromPauseRef.current();
        returnToOverview();
        return;
      }
      if (action === "cancel") {
        cancelRepetitionRef.current();
        return;
      }
      // The ungraded question side abandons the repetition and leaves for the
      // Overview; the card stays pending for the next Review visit.
      cancelRepetitionRef.current();
      returnToOverview();
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    actionBusy,
    active,
    busy,
    documentEpoch,
    deckOptionsOpen,
    presentationMode,
    selectionMenu,
    rescheduleCard,
    skipDialogCardId,
    returnToOverview,
  ]);

  // While a grade waits on Next card, give keyboard and screen-reader users the
  // Next button — but only if focus was released from the card and not moved
  // to another pane.
  useEffect(() => {
    if (!paused || gradeFeedback !== null) {
      return;
    }
    const active = document.activeElement;
    const root = reviewRootRef.current;
    if (
      active !== null &&
      active !== document.body &&
      root !== null &&
      !root.contains(active)
    ) {
      return;
    }
    nextCardRef.current?.focus({ preventScroll: true });
  }, [displayKey, gradeFeedback, paused]);

  useEffect(() => {
    if (!cardId) {
      setRevealed(false);
      setPresentation(null);
      setSelectedOptionIds([]);
      setTypedInput("");
      setTypedInputs({});
      setPreview(null);
      setHistory([]);
      setFlag(0);
      setBuriedUntil(null);
      setCardSuspended(false);
      setNote(null);
      setCardImportance(null);
      setCardRetention(null);
      servedPresentationRef.current = null;
      shownKeyRef.current = null;
      shownAtRef.current = 0;
      frozenMsRef.current = null;
      setTimerFrozenMs(null);
      setReminder(null);
      return;
    }
    if (shownKeyRef.current !== displayKey) {
      activeCardIdRef.current = cardId;
      shownKeyRef.current = displayKey;
      setRevealed(false);
      setPresentation(null);
      setSelectedOptionIds([]);
      setTypedInput("");
      setTypedInputs({});
      setFlag(0);
      setBuriedUntil(null);
      setCardSuspended(false);
      setNote(null);
      setCardImportance(null);
      setCardRetention(null);
      shownAtRef.current = Date.now();
      frozenMsRef.current = null;
      setTimerFrozenMs(null);
      setReminder(null);
    }
    let mounted = true;
    const actionVersion = cardActionVersionRef.current;
    Promise.all([
      client.getReviewCardContext(cardId),
      noteId ? client.getNote(noteId).catch(() => null) : Promise.resolve(null),
    ])
      .then(([contextResult, noteResult]) => {
        if (!mounted) {
          return;
        }
        setPreview(contextResult.preview);
        setHistory(contextResult.history);
        setStats(contextResult.stats);
        // A card action may have run while these reads were in flight; its
        // newer value must win over the snapshot fetched before it.
        if (cardActionVersionRef.current === actionVersion) {
          setFlag(contextResult.flag.flag);
          setBuriedUntil(
            contextResult.burial.buried
              ? contextResult.burial.until_day ?? null
              : null,
          );
          setCardSuspended(contextResult.suspension.suspended);
          setCardImportance(contextResult.importance);
          setCardRetention(contextResult.retention);
        }
        if (noteId) {
          noteRef.current = noteResult;
          setNote(noteResult);
        }
      })
      .catch(() => {
        if (mounted) {
          setPreview(null);
          setHistory([]);
          setStats(null);
        }
      });
    return () => {
      mounted = false;
    };
  }, [cardId, client, displayKey, noteId, statsRefreshKey]);

  // Put the card back on the side, input, and clock it had before the edit.
  // Declared after the card-context effect so that effect's question-side
  // reset does not erase the restored answer side.
  useEffect(() => {
    const restore = surfaceRestoreRef.current;
    if (!restore || returnedCard === null || displayKey !== restore.key) {
      return;
    }
    surfaceRestoreRef.current = null;
    setRevealed(restore.revealed);
    setSelectedOptionIds([...restore.selectedOptionIds]);
    setTypedInput(restore.typedInput);
    setTypedInputs({ ...restore.typedInputs });
    if (restore.presentation) {
      setPresentation(restore.presentation);
    }
    frozenMsRef.current = restore.frozenMs;
    setTimerFrozenMs(restore.frozenMs);
    setTimerEpoch((value) => value + 1);
  }, [displayKey, returnedCard]);

  // Recognition cards serve their shuffled presentation only once the card is
  // on screen.
  useEffect(() => {
    if (!isMultipleChoice || mcFreeRecall) {
      servedPresentationRef.current = null;
      return;
    }
    if (!cardId || displayKey === null || peeking) {
      return;
    }
    let served = servedPresentationRef.current;
    if (served?.key !== displayKey) {
      served = {
        key: displayKey,
        promise: client.servePresentation({
          card_id: cardId,
          session_id: presentationSessionId,
        }),
      };
      servedPresentationRef.current = served;
    }
    let mounted = true;
    served.promise
      .then((result) => {
        if (!mounted || servedPresentationRef.current !== served) {
          // A restart may have superseded this serve while it was in flight.
          return;
        }
        // A re-run of this effect must not replace an already answered
        // presentation with the unanswered one that was served first.
        setPresentation((current) =>
          current !== null &&
          current.card_id === result.card_id &&
          current.answered_at !== null
            ? current
            : result,
        );
      })
      .catch((caught: unknown) => {
        if (servedPresentationRef.current !== served) {
          return;
        }
        servedPresentationRef.current = null;
        if (mounted) {
          setError(
            caught instanceof Error ? caught.message : "Could not serve the card.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [
    cardId,
    client,
    displayKey,
    isMultipleChoice,
    mcFreeRecall,
    peeking,
    presentationEpoch,
    presentationSessionId,
  ]);

  const presetId = item?.presetId ?? null;

  useEffect(() => {
    let active = true;
    const load = () => {
      void client
        .listImportanceLabels()
        .then((labels) => {
          if (active && labels.length) {
            setImportanceLabels(labels);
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
            setRatingKeys({
              1: settings.rating_keys["1"] ?? "1",
              2: settings.rating_keys["2"] ?? "2",
              3: settings.rating_keys["3"] ?? "3",
              4: settings.rating_keys["4"] ?? "4",
            });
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
  }, [client, presetId, presetOptionsEpoch]);

  useEffect(() => {
    if (
      revealed &&
      presetOptions?.stop_timer_on_answer &&
      frozenMsRef.current === null &&
      shownAtRef.current > 0
    ) {
      frozenMsRef.current = Date.now() - shownAtRef.current;
      setTimerFrozenMs(frozenMsRef.current);
    }
  }, [presetOptions?.stop_timer_on_answer, revealed]);

  useEffect(() => {
    if (
      !item ||
      !presetOptions ||
      revealed ||
      paused ||
      deckOptionsOpen ||
      peeking ||
      overlayOpen
    ) {
      return;
    }
    const seconds = presetOptions.auto_advance_question_seconds;
    if (seconds <= 0) {
      return;
    }
    const handle = window.setTimeout(() => {
      const decision = questionAutoAdvance(
        presetOptions.auto_advance_question_action,
        { isMultipleChoice, multipleChoiceFreeRecall: mcFreeRecall },
      );
      if (decision.kind === "reminder") {
        setReminder(decision.message);
      } else if (decision.kind === "reveal") {
        setRevealed(true);
      }
    }, seconds * 1000);
    return () => window.clearTimeout(handle);
  }, [
    deckOptionsOpen,
    paused,
    isMultipleChoice,
    item,
    mcFreeRecall,
    peeking,
    presetOptions,
    overlayOpen,
    revealed,
  ]);

  // Space or Enter reveals the answer from the question side, matching the
  // Show answer button. Typing targets and focused buttons keep their keys.
  useEffect(() => {
    if (!item || revealed || deckOptionsOpen || peeking || overlayOpen) {
      return;
    }
    const win = reviewRootRef.current?.ownerDocument.defaultView ?? window;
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
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      event.preventDefault();
      if (isMultipleChoice && !mcFreeRecall) {
        if (selectedOptionIds.length > 0) {
          void answerWith(selectedOptionIds);
        }
        return;
      }
      setRevealed(true);
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    deckOptionsOpen,
    documentEpoch,
    isMultipleChoice,
    item,
    mcFreeRecall,
    peeking,
    overlayOpen,
    revealed,
    selectedOptionIds,
  ]);

  // On the graded card's pause, Space or Enter leaves it for the next card,
  // matching the Next card button. Dialogs, menus, and inputs keep their keys.
  useEffect(() => {
    if (!paused || busy || deckOptionsOpen || peeking || overlayOpen) {
      return;
    }
    const win = reviewRootRef.current?.ownerDocument.defaultView ?? window;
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
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      event.preventDefault();
      void resumeFromPauseRef.current();
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [busy, deckOptionsOpen, documentEpoch, paused, peeking, overlayOpen]);

  // ArrowLeft/ArrowRight step through cards graded in this run. The resolver
  // keeps typing/media/dialog targets and a configured arrow rating key.
  useEffect(() => {
    if (
      !active ||
      deckOptionsOpen ||
      rescheduleCard ||
      skipDialogCardId !== null ||
      propertiesOverlayOpenRef.current ||
      busy ||
      actionBusy ||
      overlayOpen
    ) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || itemRef.current === null) {
        return;
      }
      const target =
        event.target !== null &&
        typeof (event.target as Element).closest === "function"
          ? (event.target as Element)
          : null;
      const direction = resolveReviewHistoryShortcut({
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        altGraph: event.getModifierState("AltGraph"),
        target,
        peeking: peekIndexRef.current !== null,
        revealed: revealedRef.current,
        paused: pendingAdvanceRef.current !== null,
        ratingKeys,
      });
      if (direction === null) {
        return;
      }
      if (
        !canStepHistory(
          peekIndexRef.current,
          historyTrailRef.current.length,
          direction,
        )
      ) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      const interactionRoot =
        presentationMode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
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
      event.preventDefault();
      stepPeekRef.current(direction);
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    actionBusy,
    active,
    busy,
    deckOptionsOpen,
    documentEpoch,
    presentationMode,
    overlayOpen,
    ratingKeys,
    rescheduleCard,
    skipDialogCardId,
  ]);

  // Space/Enter flips the past card's side; focused buttons and inputs keep
  // their own activation.
  useEffect(() => {
    if (
      !active ||
      !peeking ||
      deckOptionsOpen ||
      rescheduleCard ||
      skipDialogCardId !== null ||
      propertiesOverlayOpenRef.current ||
      busy ||
      actionBusy ||
      overlayOpen
    ) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.key !== " " && event.key !== "Enter") ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.defaultPrevented
      ) {
        return;
      }
      const target =
        event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(PEEK_FLIP_KEEPS_KEY)) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      const interactionRoot =
        presentationMode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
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
      event.preventDefault();
      commitPeekSide(togglePeekSide(peekSideRef.current));
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    actionBusy,
    active,
    busy,
    deckOptionsOpen,
    documentEpoch,
    peeking,
    presentationMode,
    overlayOpen,
    rescheduleCard,
    skipDialogCardId,
  ]);

  // Alt+B buries the current card on every face of the repetition: the
  // question side, the answer side, and the graded pause. It runs in the
  // capture phase so a card media player or any other child handler cannot
  // swallow the chord, and the physical key is matched too so layouts that do
  // not report "b" still work. Text/media targets, open dialogs and menus,
  // another pane's focus, and a busy action keep the key.
  buryShortcutRef.current = () => {
    if (cardId) {
      void applyAction(() => client.buryCard(cardId), { skipCurrent: true });
    }
  };
  useEffect(() => {
    if (!active) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        busy ||
        actionBusy ||
        deckOptionsOpen ||
        rescheduleCard ||
        skipDialogCardId !== null ||
        propertiesOverlayOpenRef.current ||
        peekIndexRef.current !== null ||
        !cardId
      ) {
        return;
      }
      const target =
        event.target !== null &&
        typeof (event.target as Element).closest === "function"
          ? (event.target as Element)
          : null;
      if (
        !resolveReviewBuryShortcut({
          key: event.key,
          code: event.code,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          altGraph: event.getModifierState("AltGraph"),
          target,
        })
      ) {
        return;
      }
      const owner = root?.ownerDocument ?? document;
      const targetNode = event.target instanceof Node ? event.target : null;
      // Theater renders the surface inside a floating window; include its
      // chrome. body/documentElement cover the moment after the Show answer
      // button unmounts and focus has not yet been restored.
      const interactionRoot =
        root === null
          ? null
          : presentationMode === "theater"
            ? root.closest('[data-floating-window="true"]') ?? root
            : root;
      if (
        targetNode !== null &&
        targetNode !== owner &&
        targetNode !== owner.body &&
        targetNode !== owner.documentElement &&
        (interactionRoot === null || !interactionRoot.contains(targetNode))
      ) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      event.preventDefault();
      buryShortcutRef.current();
    };
    win.addEventListener("keydown", onKeyDown, true);
    return () => win.removeEventListener("keydown", onKeyDown, true);
  }, [
    actionBusy,
    active,
    busy,
    cardId,
    deckOptionsOpen,
    documentEpoch,
    presentationMode,
    rescheduleCard,
    skipDialogCardId,
  ]);

  // Alt+H opens the repetition history for the card on screen. A peeked past
  // card keeps the key meaningful; the text-entry target rule is the same as
  // Alt+B so an AltGr character still reaches a typed answer.
  historyShortcutRef.current = () => {
    const targetCardId = peekEntry?.card.cardId ?? cardId;
    if (!targetCardId) {
      return;
    }
    events.emit("reviewHistory.openRequested", {
      cardId: targetCardId,
      cardLabel: peekEntry?.card.content.question ?? item?.content.question ?? null,
      source: "review",
      panelId: instance.id,
    });
  };
  useEffect(() => {
    if (!active) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      const target =
        event.target !== null &&
        typeof (event.target as Element).closest === "function"
          ? (event.target as Element)
          : null;
      if (
        !resolveReviewHistoryOpenShortcut({
          key: event.key,
          code: event.code,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          altGraph: event.getModifierState("AltGraph"),
          target,
        })
      ) {
        return;
      }
      const owner = root?.ownerDocument ?? document;
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!reviewShortcutOwnsTarget(root, targetNode, presentationMode)) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      if (presentationMode !== "normal") {
        // Focus/Theater cover the shell; the visible card owns the chord even
        // if another pane still holds focus.
        event.stopPropagation();
      }
      event.preventDefault();
      historyShortcutRef.current();
    };
    win.addEventListener("keydown", onKeyDown, true);
    return () => win.removeEventListener("keydown", onKeyDown, true);
  }, [active, documentEpoch, presentationMode]);

  // E opens the note on screen for editing, matching Edit note in the card
  // menu: the live card's note, or the past card's while comparing. A rating
  // key configured as E keeps the key on the live card's answer side.
  editNoteShortcutRef.current = () =>
    requestNoteEdit(peekIndexRef.current !== null ? peekNoteId : noteId);
  useEffect(() => {
    if (!active) {
      return;
    }
    // A detached Review pane gets its keys from its own window.
    const win = reviewRootRef.current?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "e" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat
      ) {
        return;
      }
      const peekingNow = peekIndexRef.current !== null;
      if (!peekingNow && revealed && !paused) {
        const taken = [1, 2, 3, 4].some(
          (rating) => (ratingKeys[rating] ?? "").toLowerCase() === "e",
        );
        if (taken) {
          return;
        }
      }
      const targetNoteId = peekingNow ? peekNoteId : noteId;
      if (
        busy ||
        actionBusy ||
        deckOptionsOpen ||
        rescheduleCard ||
        skipDialogCardId !== null ||
        propertiesOverlayOpenRef.current ||
        !targetNoteId
      ) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      const root = reviewRootRef.current;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      // In Focus/Theater the visible card owns the chord even when its
      // floating-window frame, rather than the Review section, has focus.
      if (!reviewShortcutOwnsTarget(root, targetNode, presentationMode)) {
        return;
      }
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      if (
        target?.closest(
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      if (presentationMode !== "normal") {
        event.stopPropagation();
      }
      event.preventDefault();
      editNoteShortcutRef.current();
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    actionBusy,
    active,
    busy,
    deckOptionsOpen,
    documentEpoch,
    noteId,
    paused,
    peekNoteId,
    peeking,
    presentationMode,
    ratingKeys,
    rescheduleCard,
    skipDialogCardId,
    revealed,
  ]);

  // O and T switch the Review presentation (F now opens the flag palette).
  // Like E, a key configured as a rating key keeps its rating meaning on the
  // answer side; typing targets, menus, and dialogs keep the key.
  useEffect(() => {
    if (!active) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.defaultPrevented
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key !== "o" && key !== "t") {
        return;
      }
      if (revealed && !paused) {
        const taken = [1, 2, 3, 4].some(
          (rating) => (ratingKeys[rating] ?? "").toLowerCase() === key,
        );
        if (taken) {
          return;
        }
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      const reviewOwned =
        target !== null &&
        target.closest('[data-review-owned="true"]') !== null;
      const interactionRoot =
        presentationMode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
      if (
        !reviewOwned &&
        !interactionRoot.contains(targetNode) &&
        targetNode !== owner.body &&
        targetNode !== owner.documentElement
      ) {
        return;
      }
      if (
        !reviewOwned &&
        target?.closest(
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      event.preventDefault();
      const nextMode: ReviewPresentationMode =
        key === "o" ? "focus" : "theater";
      setPresentationMode((current) =>
        togglePresentation(current, nextMode),
      );
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [active, documentEpoch, paused, presentationMode, ratingKeys, revealed]);

  // Home and End jump the card on screen to its top and bottom, PageUp /
  // PageDown scroll it a page, and ArrowUp / ArrowDown scroll it a line at a
  // time, on the live card and while comparing a past one. Typing, media,
  // dialogs, and menus keep the keys, another floating surface hides the card
  // body, and a configured arrow rating key wins on the live answer side.
  useEffect(() => {
    if (
      !active ||
      deckOptionsOpen ||
      imageViewerOpen ||
      overlayOpen ||
      rescheduleCard !== null ||
      skipDialogCardId !== null ||
      selectionMenu !== null
    ) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      if (!root || !targetNode) {
        return;
      }
      const owner = root.ownerDocument;
      if (owner.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const interactionRoot =
        presentationMode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
      if (
        !interactionRoot.contains(targetNode) &&
        targetNode !== owner.body &&
        targetNode !== owner.documentElement
      ) {
        return;
      }
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      const action = resolveReviewScrollShortcut({
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        altGraph: event.getModifierState?.("AltGraph") ?? false,
        defaultPrevented: event.defaultPrevented,
        target,
        peeking: peekIndexRef.current !== null,
        revealed: revealedRef.current,
        paused: pendingAdvanceRef.current !== null,
        ratingKeys,
      });
      if (action === null) {
        return;
      }
      const body =
        peekIndexRef.current !== null
          ? root.querySelector<HTMLElement>(
              '[data-testid="review-peek-card-body"]',
            )
          : root.querySelector<HTMLElement>('[data-testid="review-card-body"]');
      if (body === null) {
        return;
      }
      event.preventDefault();
      if (action === "top") {
        body.scrollTop = 0;
      } else if (action === "bottom") {
        body.scrollTop = body.scrollHeight;
      } else if (action === "line-up" || action === "line-down") {
        // Arrow keys nudge the card a few lines at a time; holding the key
        // repeats the nudge.
        const step = 48;
        body.scrollTop += action === "line-down" ? step : -step;
      } else {
        // Like a browser page scroll: most of the viewport, leaving a small
        // overlap so the reader keeps context between pages.
        const page = Math.max(1, Math.round(body.clientHeight * 0.9));
        body.scrollTop += action === "page-down" ? page : -page;
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    active,
    deckOptionsOpen,
    documentEpoch,
    imageViewerOpen,
    overlayOpen,
    presentationMode,
    ratingKeys,
    rescheduleCard,
    skipDialogCardId,
    selectionMenu,
  ]);

  // F, P, and M open the flag palette, Card properties, and Card actions for
  // the card on screen (the past card while comparing). Alt+letter is the
  // fallback when typing, a rating key owns the plain letter, or a menu has
  // focus. Each shortcut toggles its own menu; another dialog blocks all three.
  useEffect(() => {
    if (!active || !item) {
      return;
    }
    const root = reviewRootRef.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      const targetNode = event.target instanceof Node ? event.target : null;
      const owner = root?.ownerDocument;
      if (!root || !targetNode) {
        return;
      }
      const eventInput = {
        key: event.key,
        code: event.code,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        altGraph: event.getModifierState?.("AltGraph") ?? false,
        defaultPrevented: event.defaultPrevented,
      };
      if (owner?.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const peekingNow = peekIndexRef.current !== null;
      const openMenus = openMenusRef.current;
      const openTool = peekingNow
        ? openMenus.peekFlagOpen
          ? "flags"
          : openMenus.peekPropertiesOpen
            ? "properties"
            : openMenus.peekActionsOpen
              ? "actions"
              : null
        : openMenus.flagOpen
          ? "flags"
          : openMenus.propertiesOpen
            ? "properties"
            : openMenus.actionsOpen
              ? "actions"
              : null;
      const otherOverlayOpen =
        rescheduleCard !== null ||
        skipDialogCardId !== null ||
        deckOptionsOpen ||
        selectionMenu !== null ||
        noteTypePickerTarget !== null ||
        deckPickerOpen ||
        newDeckOpen ||
        pendingTypeChange !== null ||
        pendingDeckChange !== null;
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      let plainUnavailable = Boolean(
        target?.closest(
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        ),
      );
      if (!peekingNow && revealed && !paused && !plainUnavailable) {
        plainUnavailable = [1, 2, 3, 4].some(
          (rating) =>
            (ratingKeys[rating] ?? "").toLowerCase() ===
            event.key.toLowerCase(),
        );
      }
      const match = resolveCardToolShortcut(eventInput, {
        plainUnavailable,
        otherOverlayOpen,
        openTool,
      });
      if (!match) {
        return;
      }
      // A trio menu is portaled outside the review root; any key while one is
      // open belongs to this surface (its own letter closes it, another
      // switches menus). Everything else must come from inside.
      if (!openTool) {
        const interactionRoot =
          presentationMode === "theater"
            ? root.closest('[data-floating-window="true"]') ?? root
            : root;
        if (
          !interactionRoot.contains(targetNode) &&
          targetNode !== owner?.body &&
          targetNode !== owner?.documentElement
        ) {
          return;
        }
      }
      event.preventDefault();
      event.stopPropagation();
      if (match.tool === "stats") {
        if (peekingNow) {
          // A past card has no statistics or facts surface.
          return;
        }
        setFlagOpen(false);
        setPropertiesOpen(false);
        setActionsOpen(false);
        setStatsOpen((open) => {
          persistStatsOpen(!open);
          return !open;
        });
        return;
      }
      if (match.tool === "flags") {
        if (peekingNow) {
          if (!peekFlagButtonRef.current?.cycleSelection()) {
            setPeekPropertiesOpen(false);
            setPeekActionsOpen(false);
            setPeekFlagOpen(true);
          }
        } else if (!flagButtonRef.current?.cycleSelection()) {
          setPropertiesOpen(false);
          setActionsOpen(false);
          setFlagOpen(true);
        }
        return;
      }
      if (match.tool === "properties") {
        if (peekingNow) {
          if (peekPropertiesOpen) {
            setPeekPropertiesOpen(false);
            peekPropertiesTriggerRef.current?.focus();
          } else {
            setPeekFlagOpen(false);
            setPeekActionsOpen(false);
            setPeekPropertiesInitialFocus("importance");
            setPeekPropertiesOpen(true);
            void ensurePropertiesData();
          }
        } else if (propertiesOpen) {
          setPropertiesOpen(false);
          propertiesTriggerRef.current?.focus();
        } else {
          setFlagOpen(false);
          setActionsOpen(false);
          setPropertiesInitialFocus("importance");
          setPropertiesOpen(true);
          void ensurePropertiesData();
        }
        return;
      }
      if (peekingNow) {
        const wasOpen = peekActionsOpen;
        if (!wasOpen) {
          setPeekFlagOpen(false);
          setPeekPropertiesOpen(false);
        }
        setPeekActionsOpen(!wasOpen);
        if (wasOpen) {
          peekActionsTriggerRef.current?.focus();
        }
      } else {
        const wasOpen = actionsOpen;
        if (!wasOpen) {
          setFlagOpen(false);
          setPropertiesOpen(false);
        }
        setActionsOpen(!wasOpen);
        if (wasOpen) {
          actionsTriggerRef.current?.focus();
        }
      }
    };
    win.addEventListener("keydown", onKeyDown, true);
    return () => win.removeEventListener("keydown", onKeyDown, true);
  }, [
    actionsOpen,
    active,
    deckOptionsOpen,
    deckPickerOpen,
    documentEpoch,
    flagOpen,
    item,
    newDeckOpen,
    noteTypePickerTarget,
    paused,
    peekActionsOpen,
    peekFlagOpen,
    peekPropertiesOpen,
    pendingDeckChange,
    pendingTypeChange,
    presentationMode,
    selectionMenu,
    propertiesOpen,
    ratingKeys,
    rescheduleCard,
    skipDialogCardId,
    revealed,
  ]);

  // Clicking anywhere else closes Card properties; the flag palette and the
  // card actions menu already own their own outside dismissal.
  useEffect(() => {
    if (!propertiesOpen && !peekPropertiesOpen) {
      return;
    }
    const doc = reviewRootRef.current?.ownerDocument ?? document;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('[data-testid="card-properties-menu"]') ||
        target?.closest('[data-testid="card-properties-trigger"]')
      ) {
        return;
      }
      setPropertiesOpen(false);
      setPeekPropertiesOpen(false);
    };
    doc.addEventListener("pointerdown", onPointerDown);
    return () => doc.removeEventListener("pointerdown", onPointerDown);
  }, [peekPropertiesOpen, propertiesOpen]);

  // Alt+C (or Ctrl/Cmd+Alt+C) copies the whole card: the question, then the
  // answer with a leading repeat of the question dropped. A peeked past card
  // copies the same way from its trail snapshot, so a previously graded card
  // can be copied without leaving the comparison. The status hint is the
  // feedback because the clipboard holds both sides, not just the visible
  // one. Alt+C is the working chord because Windows/WebView2 consumes
  // Ctrl+Alt+C before the page sees it.
  useEffect(() => {
    if (!active || (!item && !peekEntry)) {
      return;
    }
    const root = reviewRootRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    const win = owner.defaultView ?? window;
    const onKeyDown = (event: KeyboardEvent) => {
      const targetNode = event.target instanceof Node ? event.target : null;
      const target = targetNode instanceof HTMLElement ? targetNode : null;
      if (
        !resolveReviewCopyShortcut({
          key: event.key,
          code: event.code,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          defaultPrevented: event.defaultPrevented,
          altGraph: event.getModifierState("AltGraph"),
          target,
        }) ||
        !targetNode
      ) {
        return;
      }
      const interactionRoot =
        presentationMode === "theater"
          ? root.closest('[data-floating-window="true"]') ?? root
          : root;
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
      if (target?.closest('[role="menu"]')) {
        return;
      }
      let text = "";
      if (peekEntry) {
        text = buildReviewHistoryCopyText(peekEntry);
      } else if (item) {
        const content = item.content;
        const presented =
          presentation && presentation.card_id === item.cardId
            ? presentation
            : null;
        const answered =
          presented?.answered_at !== null &&
          presented?.answered_at !== undefined;
        const options = (presented ? orderedOptions : content.options).map(
          (option) => option.text,
        );
        const correctOptionIndexes = answered
          ? orderedOptions.flatMap((option, index) =>
              option.is_correct ? [index] : [],
            )
          : [];
        text = buildReviewCardCopyText({
          kind: content.kind,
          question: presented?.question ?? content.question,
          answer: content.answer,
          options,
          correctOptionIndexes,
          answered,
          choicesOnFront: content.front_segments.some(
            (segment) => segment.kind === "choices",
          ),
        });
      }
      if (!text) {
        return;
      }
      event.preventDefault();
      const hint = (message: string) =>
        events.emit("status.hint", { text: message });
      if (copyTextToClipboard(owner, text)) {
        hint("Card copied");
        return;
      }
      const clipboard = win.navigator.clipboard;
      if (!clipboard) {
        hint("Could not copy the card");
        return;
      }
      void clipboard
        .writeText(text)
        .then(() => hint("Card copied"))
        .catch(() => hint("Could not copy the card"));
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [
    active,
    documentEpoch,
    item,
    orderedOptions,
    peekEntry,
    presentation,
    presentationMode,
  ]);

  // While Focus or Theater covers the shell, keep Tab inside the Review pane.
  // Portaled dialogs and the command palette are outside the root and keep
  // their own focus handling. A suspended pane (another pane is active) does
  // not trap Tab.
  useEffect(() => {
    if (surfacePresentation === "normal") {
      return;
    }
    const root = reviewRootRef.current;
    if (!root) {
      return;
    }
    const owner = root.ownerDocument;
    const win = owner.defaultView ?? window;
    const currentFocus = owner.activeElement;
    if (!(currentFocus instanceof Node) || !root.contains(currentFocus)) {
      root.focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      // Resolve the surface here: in Theater it lives inside the floating
      // window, which includes its close button and grip in the same Tab cycle.
      const currentRoot = reviewRootRef.current;
      if (!currentRoot) {
        return;
      }
      const host =
        surfacePresentation === "theater"
          ? currentRoot.closest('[data-floating-window="true"]') ?? currentRoot
          : currentRoot;
      if (
        !host.contains(target) &&
        target !== owner.body &&
        target !== owner.documentElement
      ) {
        return;
      }
      const focusable = Array.from(
        host.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = owner.activeElement;
      if (!event.shiftKey && (active === last || active === currentRoot)) {
        event.preventDefault();
        first.focus();
      } else if (
        event.shiftKey &&
        (active === first || active === currentRoot)
      ) {
        event.preventDefault();
        last.focus();
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [documentEpoch, surfacePresentation]);

  async function answerWith(optionIds: string[]) {
    if (peekIndexRef.current !== null) {
      return;
    }
    if (!presentation || presentation.answered_at !== null || optionIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const answered = await client.answerPresentation(presentation.presentation_id, {
        selected_option_ids: optionIds,
      });
      setPresentation(answered);
      setSelectedOptionIds(answered.selected_option_ids ?? []);
      setRevealed(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not record the answer.");
    } finally {
      setBusy(false);
    }
  }

  function submitSelection() {
    void answerWith(selectedOptionIds);
  }

  function streamLogId(key: string): string {
    if (streamLogIdRef.current?.key !== key) {
      streamLogIdRef.current = { key, id: crypto.randomUUID() };
    }
    return streamLogIdRef.current.id;
  }

  async function submit(rating: number) {
    if (peekIndexRef.current !== null || guestStartingRef.current) {
      return;
    }
    if (gradeFeedbackRef.current !== null) {
      return;
    }
    if (guestLimitPrompt !== null) {
      // The held rating is waiting on Continue/Stop; do not submit it twice.
      return;
    }
    if (guestRef.current !== null) {
      await submitGuest(rating);
      return;
    }
    if (!item) {
      return;
    }
    const elapsed =
      frozenMsRef.current ??
      (shownAtRef.current > 0 ? Date.now() - shownAtRef.current : 0);
    const maxSeconds = presetOptions?.max_answer_seconds ?? 0;
    const durationMs =
      maxSeconds > 0 ? Math.min(elapsed, maxSeconds * 1000) : elapsed;
    const currentSessionId = sessionId;
    const logId = displayKey !== null ? streamLogId(displayKey) : undefined;
    const adHocRequest = adHocRef.current;
    const gradeDeadline = beginGradeFeedback(rating);
    setBusy(true);
    setError(null);
    try {
      if (adHocRequest?.mode === "cram") {
        const cramEntryId = logId ?? crypto.randomUUID();
        const cram = await client.gradeCram({
          card_id: item.cardId,
          rating,
          duration_ms: Math.max(0, Math.round(durationMs)),
          ...(logId ? { review_log_id: logId } : {}),
          ...(isMultipleChoice && presentation !== null
            ? { presentation_id: presentation.presentation_id }
            : {}),
        });
        setReviewedInRun((count) => count + 1);
        setCramPractice(cram.scheduled ? null : cram.preview ?? null);
        if (cram.scheduled && cram.review) {
          setLastGrade({
            logId: cram.review.log_id,
            cardId: item.cardId,
            rating,
            sessionId: null,
          });
          events.emit("review.submitted", {
            cardId: item.cardId,
            rating,
            sessionId: null,
          });
        } else {
          setLastGrade(null);
        }
        cramGradedIdsRef.current.add(item.cardId);
        if (nextCardEnabledRef.current) {
          const pending: PendingAdvance = {
            sessionState: null,
            ended: false,
            rating,
            entryId: cramEntryId,
          };
          pendingAdvanceRef.current = pending;
          setPendingAdvance(pending);
          pendingCramCardIdRef.current = item.cardId;
          frozenMsRef.current = Math.max(0, Math.round(durationMs));
          setTimerFrozenMs(frozenMsRef.current);
          setTimerEpoch((value) => value + 1);
          setFocusEpoch((value) => value + 1);
          await settleGradeFeedback(gradeDeadline);
          setForcedCardId(null);
          clearReturnedCard();
          return;
        }
        pushCurrentGrade(cramEntryId, rating, "cram", null, "cram");
        await settleGradeFeedback(gradeDeadline);
        setForcedCardId(null);
        clearReturnedCard();
        setStream((current) =>
          current ? streamWithoutCard(current, item.cardId) : current,
        );
        resetCardSurface();
        return;
      }
      const result = await client.submitReview(
        {
          session_id: currentSessionId,
          card_id: item.cardId,
          rating,
          expected_version: undefined,
          duration_ms: Math.max(0, Math.round(durationMs)),
          ...(logId ? { review_log_id: logId } : {}),
          ...(isMultipleChoice && presentation !== null
            ? { presentation_id: presentation.presentation_id }
            : {}),
          ...(adHocRequest?.mode === "forced" ? { bypass_limits: true } : {}),
        },
        "delta",
      );
      setReviewedInRun((count) => count + 1);
      const nextState =
        result.session ??
        (result.delta && state && item.itemId
          ? patchSessionState(state, result.delta, item.itemId)
          : null);
      setLastGrade({
        logId: result.review.log_id,
        cardId: item.cardId,
        rating,
        sessionId: currentSessionId,
      });
      events.emit("review.submitted", {
        cardId: item.cardId,
        rating,
        sessionId: currentSessionId,
      });
      if (nextCardEnabledRef.current) {
        // Leave the graded card on screen with its back showing and hold the
        // queue update until the learner presses Next card.
        const pending: PendingAdvance =
          currentSessionId === null
            ? {
                sessionState: null,
                ended: false,
                rating,
                entryId: result.review.log_id,
              }
            : {
                sessionState: nextState,
                ended:
                  nextState !== null &&
                  nextState.session.status !== "active",
                rating,
                entryId: result.review.log_id,
              };
        pendingAdvanceRef.current = pending;
        setPendingAdvance(pending);
        frozenMsRef.current = Math.max(0, Math.round(durationMs));
        setTimerFrozenMs(frozenMsRef.current);
        setTimerEpoch((value) => value + 1);
        setFocusEpoch((value) => value + 1);
        // Refresh the graded card's own statistics so the pause shows its
        // updated retrievability, counts, and the review that was just logged.
        const gradedCardId = item.cardId;
        void client
          .getReviewCardContext(gradedCardId)
          .then((context) => {
            if (
              pendingAdvanceRef.current === null ||
              activeCardIdRef.current !== gradedCardId
            ) {
              return;
            }
            setPreview(context.preview);
            setHistory(context.history);
            setStats(context.stats);
          })
          .catch(() => {
            // Keep the pre-grade snapshot if the refresh fails.
          });
        await settleGradeFeedback(gradeDeadline);
        setForcedCardId(null);
        clearReturnedCard();
        return;
      }
      pushCurrentGrade(
        result.review.log_id,
        rating,
        currentSessionId === null ? "stream" : "session",
        currentSessionId,
        currentSessionId === null
          ? adHocRequest?.mode === "forced"
            ? "forced"
            : "standard"
          : null,
      );
      if (currentSessionId === null) {
        const queue = await load({
          notBefore: gradeDeadline,
          beforeCommit: () => {
            setForcedCardId(null);
            clearReturnedCard();
          },
        });
        if (adHocRef.current) {
          finishAdHocQueue(queue);
        }
      } else if (nextState && nextState.session.status !== "active") {
        events.emit("session.ended", {
          sessionId: nextState.session.session_id,
          status: nextState.session.status,
        });
        await load({
          notBefore: gradeDeadline,
          beforeCommit: () => {
            setForcedCardId(null);
            clearReturnedCard();
            setState(nextState);
            setCompletedSession(nextState);
          },
        });
      } else {
        await settleGradeFeedback(gradeDeadline);
        setForcedCardId(null);
        clearReturnedCard();
        setState(nextState);
      }
    } catch (caught) {
      clearGradeFeedback();
      setError(caught instanceof Error ? caught.message : "Could not submit the review.");
    } finally {
      if (gradeFeedbackRef.current !== null) {
        await settleGradeFeedback(gradeDeadline);
      }
      setBusy(false);
    }
  }

  /**
   * Grade the current guest card sessionlessly. The live queue, session,
   * stream, ad-hoc request, and finished set are never touched; only the guest
   * cursor, the trail, and the one-step undo move.
   */
  async function submitGuest(rating: number) {
    if (gradeFeedbackRef.current !== null) {
      return;
    }
    const current = guestRef.current;
    if (current === null) {
      return;
    }
    const guestCard = guestCurrentItem(current);
    if (guestCard === null) {
      return;
    }
    const elapsed =
      frozenMsRef.current ??
      (shownAtRef.current > 0 ? Date.now() - shownAtRef.current : 0);
    const maxSeconds = presetOptions?.max_answer_seconds ?? 0;
    const durationMs = Math.max(
      0,
      Math.round(maxSeconds > 0 ? Math.min(elapsed, maxSeconds * 1000) : elapsed),
    );
    const key = guestDisplayKey(guestCard, current.mode);
    const logId = streamLogId(key);
    const presentationId =
      isMultipleChoice && presentation !== null
        ? presentation.presentation_id
        : null;
    const gradeDeadline = beginGradeFeedback(rating);
    setBusy(true);
    setError(null);
    try {
      let entryId = logId;
      if (current.mode === "cram") {
        const cram = await client.gradeCram({
          card_id: guestCard.card_id,
          rating,
          duration_ms: durationMs,
          review_log_id: logId,
          ...(presentationId ? { presentation_id: presentationId } : {}),
        });
        if (cram.scheduled && cram.review) {
          entryId = cram.review.log_id;
          setLastGrade({
            logId: cram.review.log_id,
            cardId: guestCard.card_id,
            rating,
            sessionId: null,
            guest: true,
            guestIndex: current.index,
            guestItem: guestCard,
          });
          events.emit("review.submitted", {
            cardId: guestCard.card_id,
            rating,
            sessionId: null,
          });
        } else {
          // A practice-only Cram grade writes no log, so there is no undo.
          setLastGrade(null);
        }
      } else {
        const result = await client.submitReview(
          {
            session_id: null,
            card_id: guestCard.card_id,
            rating,
            duration_ms: durationMs,
            review_log_id: logId,
            ...(current.mode === "forced" ? { bypass_limits: true } : {}),
            ...(presentationId ? { presentation_id: presentationId } : {}),
          },
          "full",
        );
        entryId = result.review.log_id;
        setLastGrade({
          logId: result.review.log_id,
          cardId: guestCard.card_id,
          rating,
          sessionId: null,
          guest: true,
          guestIndex: current.index,
          guestItem: guestCard,
        });
        events.emit("review.submitted", {
          cardId: guestCard.card_id,
          rating,
          sessionId: null,
        });
      }
      noteIdsGradedRef.current.add(guestCard.content.note_id);
      if (nextCardEnabledRef.current) {
        const pending: PendingAdvance = {
          sessionState: null,
          ended: false,
          rating,
          entryId,
        };
        pendingAdvanceRef.current = pending;
        setPendingAdvance(pending);
        frozenMsRef.current = durationMs;
        setTimerFrozenMs(frozenMsRef.current);
        setTimerEpoch((value) => value + 1);
        setFocusEpoch((value) => value + 1);
        await settleGradeFeedback(gradeDeadline);
        return;
      }
      pushCurrentGrade(
        entryId,
        rating,
        guestHistorySource(current.mode),
        null,
        current.mode,
        true,
      );
      await advanceGuestAfterGrade(gradeDeadline);
    } catch (caught) {
      clearGradeFeedback();
      if (current.mode === "standard" && isDailyLimitError(caught)) {
        // Pause with an explicit Continue-as-Forced or Stop; no silent fallback.
        setGuestLimitPrompt(rating);
        return;
      }
      const blocked =
        caught instanceof FsrsCardsApiError &&
        (caught.status === 404 ||
          caught.code.includes("card_not_found") ||
          caught.code.includes("card_suspended"));
      if (blocked) {
        guestSkippedRef.current += 1;
        await advanceGuestAfterGrade();
        return;
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not submit the guest review.",
      );
    } finally {
      if (gradeFeedbackRef.current !== null) {
        await settleGradeFeedback(gradeDeadline);
      }
      setBusy(false);
    }
  }

  /** Continue the remaining guest cards as Forced after a Standard 409. */
  function continueGuestAsForced() {
    const current = guestRef.current;
    const rating = guestLimitPrompt;
    if (current === null || rating === null) {
      return;
    }
    const forced: GuestBatchState = { ...current, mode: "forced" };
    guestRef.current = forced;
    setGuest(forced);
    setGuestLimitPrompt(null);
    void submitGuest(rating);
  }

  /** Stop the guest batch from the daily-limit prompt. */
  function stopGuestFromLimit() {
    setGuestLimitPrompt(null);
    finishGuestBatchRef.current();
  }

  /**
   * Undo the latest grade. The server restores the card's exact pre-review
   * state, removes the review everywhere, and reopens the card; this pane just
   * puts the reviewer back on that card with a fresh question side.
   */
  async function undoGrade() {
    if (peekIndexRef.current !== null || !lastGrade || busy) {
      return;
    }
    const target = lastGrade;
    setBusy(true);
    setError(null);
    try {
      const result = await client.undoReview(target.logId);
      setLastGrade(null);
      // A fresh grade needs a fresh idempotency id, never the removed log's.
      streamLogIdRef.current = null;
      // A grade that was undone never joins the history trail. Prefer the exact
      // log id so an older undo cannot remove a newer Quick Find grade for the
      // same card; fall back to the newest card entry for older trails.
      const byLogId = removeHistoryEntry(
        historyTrailRef.current,
        target.logId,
      );
      commitTrail(
        byLogId.length === historyTrailRef.current.length
          ? removeHistoryCard(historyTrailRef.current, target.cardId)
          : byLogId,
      );
      // Undoing a grade ends the pause: the restored card is unrated again.
      pendingAdvanceRef.current = null;
      setPendingAdvance(null);
      events.emit("review.undone", {
        cardId: target.cardId,
        rating: target.rating,
        sessionId: target.sessionId,
      });
      if (target.guest) {
        // A guest undo never touches the live session, queue, or forced card.
        const batch = guestRef.current;
        if (batch !== null) {
          const currentItem = guestCurrentItem(batch);
          if (
            target.guestItem &&
            currentItem?.card_id !== target.cardId
          ) {
            const reinserted = guestReinsert(
              batch,
              target.guestItem,
              target.guestIndex ?? batch.index,
            );
            guestRef.current = reinserted;
            setGuest(reinserted);
          }
          resetCardSurface();
          setGuestLimitPrompt(null);
        }
        return;
      }
      setReviewedInRun((count) => Math.max(0, count - 1));
      setForcedCardId(result.card.card_id);
      clearReturnedCard();
      setRevealed(false);
      setSelectedOptionIds([]);
      setTypedInput("");
      setTypedInputs({});
      setPresentation(null);
      servedPresentationRef.current = null;
      setPresentationEpoch((value) => value + 1);
      frozenMsRef.current = null;
      setTimerFrozenMs(null);
      shownAtRef.current = Date.now();
      setTimerEpoch((value) => value + 1);
      if (adHocRef.current?.mode === "cram") {
        cramGradedIdsRef.current.delete(target.cardId);
        setCramPractice(null);
        const original = cramOriginalRef.current;
        if (original) {
          setStream(streamWithoutCards(original, cramGradedIdsRef.current));
        }
      } else if (result.session) {
        setState(result.session);
        if (result.session.session.status !== "active") {
          await load();
        }
      } else {
        await load();
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not undo the grade.",
      );
    } finally {
      setBusy(false);
    }
  }

  const submitRef = useRef(submit);
  submitRef.current = submit;

  // On the answer side the configured rating keys submit that rating, and
  // Enter or Space submit Good — Anki's convention. Typing targets, focused
  // buttons, and open menus keep their keys so nothing fires twice.
  useEffect(() => {
    if (
      !item ||
      !revealed ||
      paused ||
      busy ||
      deckOptionsOpen ||
      peekIndexRef.current !== null ||
      peeking ||
      overlayOpen ||
      guestLimitPrompt !== null
    ) {
      return;
    }
    const win = reviewRootRef.current?.ownerDocument.defaultView ?? window;
    const keyToRating = new Map<string, number>();
    for (const rating of [1, 2, 3, 4]) {
      const key = ratingKeys[rating];
      if (key) {
        keyToRating.set(key.toLowerCase(), rating);
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      ) {
        return;
      }
      let rating: number | undefined;
      if (event.key === " " || event.key === "Enter") {
        // A focused button keeps its own activation so nothing fires twice.
        if (target?.closest("button")) {
          return;
        }
        rating = 3;
      } else {
        rating = keyToRating.get(event.key.toLowerCase());
      }
      if (rating === undefined) {
        return;
      }
      event.preventDefault();
      void submitRef.current(rating);
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [busy, deckOptionsOpen, documentEpoch, guestLimitPrompt, item, paused, peeking, overlayOpen, ratingKeys, revealed]);

  useEffect(() => {
    if (
      !item ||
      !presetOptions ||
      !revealed ||
      paused ||
      deckOptionsOpen ||
      peeking ||
      overlayOpen ||
      guestLimitPrompt !== null
    ) {
      return;
    }
    const seconds = presetOptions.auto_advance_answer_seconds;
    if (seconds <= 0) {
      return;
    }
    const handle = window.setTimeout(() => {
      const decision = answerAutoAdvance(
        presetOptions.auto_advance_answer_action,
      );
      if (decision.kind === "rate") {
        void submitRef.current(decision.rating);
      } else {
        setReminder(decision.message);
      }
    }, seconds * 1000);
    return () => window.clearTimeout(handle);
  }, [deckOptionsOpen, guestLimitPrompt, item, paused, peeking, presetOptions, overlayOpen, revealed]);

  async function skip() {
    if (
      peekIndexRef.current !== null ||
      guestRef.current !== null ||
      guestStartingRef.current
    ) {
      return;
    }
    if (pendingAdvanceRef.current !== null) {
      // The card on screen was graded already; Skip just moves on.
      setBusy(true);
      try {
        await resumeFromPause();
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!item?.itemId) {
      return;
    }
    setBusy(true);
    try {
      setState(await client.skipSessionItem(item.itemId));
      setForcedCardId(null);
      setRevealed(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not skip the card.");
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(action: "pause" | "end") {
    if (
      peekIndexRef.current !== null ||
      guestRef.current !== null ||
      guestStartingRef.current ||
      !state
    ) {
      return;
    }
    resetReviewHistoryRef.current();
    // Ending or pausing the set leaves the graded pause behind.
    pendingAdvanceRef.current = null;
    setPendingAdvance(null);
    setBusy(true);
    try {
      const currentId = state.session.session_id;
      if (action === "pause") {
        await client.pauseSession(currentId);
        events.emit("session.paused", { sessionId: currentId });
      } else {
        const next = await client.endSession(currentId, { reason: "manual" });
        events.emit("session.ended", {
          sessionId: currentId,
          status: next.session.status,
        });
        // An explicit end closes this set's undo; only auto-completion reopens.
        setLastGrade(null);
        setForcedCardId(null);
      }
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the session.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshCardOptions(targetCardId: string) {
    // A later card action increments the version. Without this guard, the
    // reads started by an earlier action can resolve after the newer action
    // and restore the value it just changed (for example a flag cleared with
    // a second click on the same swatch).
    const actionVersion = cardActionVersionRef.current;
    try {
      const [flagResult, burialResult, suspensionResult, importanceResult, retentionResult] =
        await Promise.all([
          client.getCardFlag(targetCardId),
          client.getCardBurial(targetCardId),
          client.getCardSuspension(targetCardId),
          client.getCardImportance(targetCardId),
          client.getCardRetention(targetCardId),
        ]);
      if (
        activeCardIdRef.current !== targetCardId ||
        cardActionVersionRef.current !== actionVersion
      ) {
        return;
      }
      setFlag(flagResult.flag);
      setBuriedUntil(burialResult.buried ? burialResult.until_day ?? null : null);
      setCardSuspended(suspensionResult.suspended);
      setCardImportance(importanceResult);
      setCardRetention(retentionResult);
    } catch {
      // Keep the values already shown; the next card load retries.
    }
  }

  async function applyAction(
    action: () => Promise<unknown>,
    options: {
      skipCurrent?: boolean;
      skipNote?: boolean;
      reloadCurrent?: boolean;
    } = {},
  ) {
    if (peekIndexRef.current !== null || guestStartingRef.current) {
      return;
    }
    const guestBatch = guestRef.current;
    if (guestBatch !== null) {
      const guestCard = guestCurrentItem(guestBatch);
      setActionBusy(true);
      cardActionVersionRef.current += 1;
      setError(null);
      try {
        await action();
        if (options.skipCurrent || options.skipNote) {
          if (options.skipNote && guestCard) {
            // Re-check the note's remaining guest cards; a deleted or
            // suspended note must not be graded after this.
            noteIdsGradedRef.current.add(guestCard.content.note_id);
          }
          guestSkippedRef.current += 1;
          events.emit("cards.changed", { source: "review", panelId: instance.id });
          await advanceGuestAfterGrade();
          return;
        }
        // A non-skipping card edit stays on the same guest card: refresh its
        // options and let the effect reload the card context.
        if (guestCard) {
          void refreshCardOptions(guestCard.card_id);
        }
        setStatsRefreshKey((key) => key + 1);
        events.emit("cards.changed", { source: "review", panelId: instance.id });
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not apply the action.",
        );
      } finally {
        setActionBusy(false);
      }
      return;
    }
    if (!item && !state) {
      return;
    }
    setActionBusy(true);
    cardActionVersionRef.current += 1;
    setError(null);
    try {
      await action();
      const pending = pendingAdvanceRef.current;
      if (options.skipNote && noteId) {
        // While a grade waits on Next card, the note's remaining set members
        // are skipped from the queue update the pause is holding.
        if (pending) {
          pendingAdvanceRef.current = null;
          setPendingAdvance(null);
        }
        const base = pending?.sessionState ?? state;
        if (base) {
          const targets = base.items.filter(
            (entry) =>
              entry.status === "planned" &&
              entry.content.note_id === noteId,
          );
          let next = base;
          for (const target of targets) {
            next = await client.skipSessionItem(target.item_id);
          }
          setState(next);
          if (pending?.ended) {
            events.emit("session.ended", {
              sessionId: next.session.session_id,
              status: next.session.status,
            });
            await load();
          }
        } else {
          await load();
        }
        clearReturnedCard();
        setRevealed(false);
      } else if (options.skipCurrent) {
        // An undone/forced card must not stay on screen after it is buried.
        setForcedCardId(null);
        clearReturnedCard();
        if (pending) {
          // The graded card already left the queue; the pause simply ends.
          await resumeFromPause();
        } else if (item?.itemId && !options.reloadCurrent) {
          setState(await client.skipSessionItem(item.itemId));
          setRevealed(false);
        } else {
          // A same-day skip keeps the session item planned; the reloaded
          // state omits it from next_item until its threshold is reached.
          await load();
          setRevealed(false);
        }
      } else if (cardId) {
        void refreshCardOptions(cardId);
      }
      events.emit("cards.changed", { source: "review", panelId: instance.id });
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
    if (value > 0) {
      rememberLastFlag(value);
    }
    await applyAction(async () => {
      const updated = await client.setCardFlag(cardId, { flag: value });
      setFlag(updated.flag);
    });
  }

  async function openRescheduleFor(targetCardId: string | null) {
    if (!targetCardId) {
      return;
    }
    try {
      const context = await client.getCardRescheduleContext(targetCardId);
      setRescheduleCard({
        cardId: targetCardId,
        state: context.state,
        dueDay: context.due_day,
        daysUntilDue: context.days_until_due,
        importanceTier: context.importance_tier,
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not open the reschedule dialog.",
      );
    }
  }

  /** Float this card's deck options over the reviewer and pause the card. */
  function openDeckOptions() {
    if (!note) {
      return;
    }
    setDeckOptionsOpen(true);
    events.emit("deck.optionsWindowRequested", {
      deckId: note.deck_id,
      panelId: instance.id,
    });
  }

  /** Deck options opened from the card menu return to the menu on close. */
  function openDeckOptionsFromMenu() {
    if (!note) {
      return;
    }
    deckOptionsFromActionsRef.current = true;
    openDeckOptions();
  }

  function copyIdentifier(value: string | null, label: string) {
    if (value === null) {
      return;
    }
    const owner = reviewRootRef.current?.ownerDocument ?? document;
    const win = owner.defaultView ?? window;
    const hint = (message: string) =>
      events.emit("status.hint", { text: message });
    if (copyTextToClipboard(owner, value)) {
      hint(`${label} copied`);
      return;
    }
    const clipboard = win.navigator.clipboard;
    if (!clipboard) {
      hint(`Could not copy the ${label.toLowerCase()}`);
      return;
    }
    void clipboard
      .writeText(value)
      .then(() => hint(`${label} copied`))
      .catch(() => hint(`Could not copy the ${label.toLowerCase()}`));
  }

  async function setCardImportanceValue(tier: "a" | "b" | "c" | null) {
    if (!cardId) {
      return;
    }
    await applyAction(async () => {
      const updated = await client.setCardImportance(cardId, { tier });
      setCardImportance(updated);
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

  function leavePropertiesFor(
    row: CardPropertiesRow,
    origin: "live" | "peek",
  ) {
    setPropertiesOrigin(origin);
    setPropertiesReturnRow(row);
    setPropertiesOpen(false);
    setPeekPropertiesOpen(false);
  }

  function restoreProperties() {
    const row = propertiesReturnRow;
    if (row === null) {
      return;
    }
    setPropertiesReturnRow(null);
    if (propertiesOrigin === "peek") {
      setPeekPropertiesOpen(true);
      setPeekPropertiesFocusRow(row);
    } else {
      setPropertiesOpen(true);
      setPropertiesFocusRow(row);
    }
  }

  async function ensurePropertiesData(): Promise<boolean> {
    if (noteTypes !== null && decks.length > 0) {
      return true;
    }
    setPropertiesLoading(true);
    try {
      const [types, deckList] = await Promise.all([
        noteTypes === null ? client.listNoteTypes() : Promise.resolve(noteTypes),
        decks.length === 0 ? client.listDecks() : Promise.resolve(decks),
      ]);
      setNoteTypes(types);
      setDecks(deckList);
      return true;
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load the note types and decks.",
      );
      return false;
    } finally {
      setPropertiesLoading(false);
    }
  }

  async function togglePropertiesMenu() {
    if (propertiesOpen) {
      setPropertiesOpen(false);
      return;
    }
    setFlagOpen(false);
    setActionsOpen(false);
    setPropertiesOpen(true);
    await ensurePropertiesData();
  }

  async function togglePeekPropertiesMenu() {
    if (peekPropertiesOpen) {
      setPeekPropertiesOpen(false);
      return;
    }
    setPeekFlagOpen(false);
    setPeekActionsOpen(false);
    setPeekPropertiesOpen(true);
    await ensurePropertiesData();
  }

  function closePropertiesMenu() {
    setPropertiesOpen(false);
    propertiesTriggerRef.current?.focus();
  }

  function closePeekPropertiesMenu() {
    setPeekPropertiesOpen(false);
    peekPropertiesTriggerRef.current?.focus();
  }

  async function openNoteTypePicker(
    target: { noteId: string; selectedKey: string },
    origin: "live" | "peek",
  ) {
    leavePropertiesFor("note-type", origin);
    if (noteTypes !== null) {
      setNoteTypePickerTarget(target);
      return;
    }
    setPropertiesLoading(true);
    try {
      setNoteTypes(await client.listNoteTypes());
      setNoteTypePickerTarget(target);
    } catch (caught) {
      restoreProperties();
      setError(
        caught instanceof Error ? caught.message : "Could not load the note types.",
      );
    } finally {
      setPropertiesLoading(false);
    }
  }

  function closeNoteTypePicker() {
    setNoteTypePickerTarget(null);
    restoreProperties();
  }

  function chooseNoteType(key: string) {
    const target = noteTypePickerTarget;
    const chosen = noteTypes?.find((type) => type.key === key);
    setNoteTypePickerTarget(null);
    if (!target || key === target.selectedKey) {
      restoreProperties();
      return;
    }
    setPendingTypeChange({
      key,
      name: chosen?.name ?? key,
      noteId: target.noteId,
    });
  }

  function cancelTypeChange() {
    setPendingTypeChange(null);
    restoreProperties();
  }

  async function applyTypeChange() {
    if (!pendingTypeChange || changeBusy) {
      return;
    }
    const target = pendingTypeChange;
    setChangeBusy(true);
    setError(null);
    try {
      await client.updateNote(target.noteId, { note_type: target.key });
      setPendingTypeChange(null);
      setPropertiesReturnRow(null);
      setChangeNotice(`Note type changed to ${target.name}.`);
      exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
      events.emit("cards.changed", {});
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not change the note type.",
      );
    } finally {
      setChangeBusy(false);
    }
  }

  async function openDeckPicker(
    target: { noteId: string; currentDeckId: string | null },
    origin: "live" | "peek",
  ) {
    leavePropertiesFor("deck", origin);
    try {
      const deckList = await client.listDecks();
      setDecks(deckList);
      setDeckPickerTarget(target);
      setDeckPickerInitialId(target.currentDeckId);
      setDeckPickerOpen(true);
    } catch (caught) {
      restoreProperties();
      setError(caught instanceof Error ? caught.message : "Could not load the decks.");
    }
  }

  function closeDeckPicker() {
    setDeckPickerOpen(false);
    setDeckPickerTarget(null);
    setDeckPickerInitialId(null);
    restoreProperties();
  }

  function openNewDeckFromPicker() {
    setDeckPickerOpen(false);
    setDeckPickerInitialId(null);
    setNewDeckOrigin("deck-picker");
    setNewDeckOpen(true);
  }

  function closeNewDeck() {
    setNewDeckOpen(false);
    const cameFromPicker = newDeckOrigin === "deck-picker";
    setNewDeckOrigin(null);
    if (cameFromPicker) {
      setDeckPickerOpen(true);
    } else {
      restoreProperties();
    }
  }

  function handleNewDeckCreated(deckId: string, updatedDecks: DeckOut[]) {
    setDecks(updatedDecks);
    setNewDeckOpen(false);
    setNewDeckOrigin(null);
    setDeckPickerInitialId(deckId);
    setDeckPickerOpen(true);
  }

  function chooseDeck(deckId: string) {
    const target = deckPickerTarget;
    setDeckPickerOpen(false);
    setDeckPickerTarget(null);
    setDeckPickerInitialId(null);
    if (!target || deckId === target.currentDeckId) {
      restoreProperties();
      return;
    }
    setPendingDeckChange({
      deckId,
      label: deckLabel(deckId) ?? "the selected deck",
      noteId: target.noteId,
    });
  }

  function cancelDeckChange() {
    setPendingDeckChange(null);
    restoreProperties();
  }

  async function applyDeckChange() {
    if (!pendingDeckChange || changeBusy) {
      return;
    }
    const target = pendingDeckChange;
    setChangeBusy(true);
    setError(null);
    try {
      await client.moveNotesToDeck({
        note_ids: [target.noteId],
        deck_id: target.deckId,
      });
      setPendingDeckChange(null);
      setPropertiesReturnRow(null);
      setChangeNotice(`Moved to ${target.label}.`);
      exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
      events.emit("decks.changed", {});
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not move the note.",
      );
    } finally {
      setChangeBusy(false);
    }
  }

  /**
   * Open a note in the Notes editor. When Review already holds the raw note
   * (the displayed card or the peeked card), hand it over so the editor can
   * paint immediately instead of re-fetching it.
   */
  function requestNoteEdit(targetNoteId: string | null) {
    if (!targetNoteId) {
      return;
    }
    const candidate =
      note?.note_id === targetNoteId
        ? note
        : peekState?.note?.note_id === targetNoteId
          ? peekState.note
          : null;
    if (candidate) {
      primeNoteEditor(candidate);
    }
    // The Notes editor replaces this pane, so the round trip must carry the
    // live card (and any graded pause) across the remount. Editing a past card
    // also carries that comparison layer so the same card comes back on screen.
    if (
      item !== null &&
      displayKey !== null &&
      (targetNoteId === item.content.note_id ||
        peekEntryIdRef.current !== null)
    ) {
      const guestBatch = guestRef.current;
      rememberReviewEditorReturn(instance.id, {
        cardId: item.cardId,
        displayKey,
        item,
        pending: pendingAdvanceRef.current,
        revealed: revealedRef.current,
        selectedOptionIds,
        typedInput,
        typedInputs,
        presentation,
        frozenMs: frozenMsRef.current,
        adHoc: adHocRef.current,
        cram:
          adHocRef.current?.mode === "cram" && cramOriginalRef.current !== null
            ? {
                original: cramOriginalRef.current,
                graded: [...cramGradedIdsRef.current],
                practice: cramPractice,
              }
            : null,
        guest: guestBatch
          ? {
              mode: guestBatch.mode,
              items: [...guestBatch.items],
              index: guestBatch.index,
              label: guestBatch.label,
              surface: guestSurfaceRef.current,
              clock: guestClockRef.current,
              skipped: guestSkippedRef.current,
              gradedNoteIds: [...noteIdsGradedRef.current],
            }
          : null,
        peek:
          peekEntryIdRef.current !== null
            ? {
                entryId: peekEntryIdRef.current,
                side: peekSideRef.current,
                clock: peekClockRef.current,
              }
            : null,
      });
    }
    events.emit("note.editRequested", { noteId: targetNoteId });
  }

  function openNoteForTemplates(targetNoteId: string | null) {
    if (!targetNoteId) {
      return;
    }
    setPropertiesOpen(false);
    setPeekPropertiesOpen(false);
    requestNoteEdit(targetNoteId);
  }

  async function runPeekAction(action: () => Promise<void>) {
    if (peekActionBusyRef.current) {
      return;
    }
    peekActionBusyRef.current = true;
    setPeekActionBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the past card.",
      );
    } finally {
      peekActionBusyRef.current = false;
      setPeekActionBusy(false);
    }
  }

  /** Whether the peek still shows the trail entry an action started from. */
  function isCurrentPeekEntry(entryId: string | null): boolean {
    return entryId !== null && peekEntryIdRef.current === entryId;
  }

  /**
   * Undo the grade behind the peeked trail entry. The server restores that
   * card; the pane leaves the comparison, keeps any held Next-card pause in
   * the trail, removes the entry, and returns to the restored card.
   */
  async function undoPeekGrade() {
    if (peekActionBusyRef.current || busy) {
      return;
    }
    if (
      guestRef.current !== null ||
      guestStartingRef.current ||
      adHocRef.current?.mode === "cram"
    ) {
      return;
    }
    const trail = historyTrailRef.current;
    const entryId = peekEntryIdRef.current;
    const index =
      entryId === null ? -1 : trail.findIndex((entry) => entry.id === entryId);
    const target = index === -1 ? null : trail[index] ?? null;
    if (target === null || peekUndoHint(target, trail, RATING_LABELS) === null) {
      return;
    }
    peekActionBusyRef.current = true;
    setPeekActionBusy(true);
    setError(null);
    try {
      const result = await client.undoReview(target.id);
      const held = pendingAdvanceRef.current;
      if (held !== null) {
        const trailSessionId =
          held.sessionState?.session.session_id ?? sessionId;
        const source: PeekHistorySource =
          trailSessionId === null ? "stream" : "session";
        const registerMode: ReviewRegisterMode =
          trailSessionId !== null
            ? null
            : adHocRef.current?.mode === "forced"
              ? "forced"
              : "standard";
        pushCurrentGrade(
          held.entryId,
          held.rating,
          source,
          trailSessionId,
          registerMode,
        );
        pendingAdvanceRef.current = null;
        setPendingAdvance(null);
        pendingCramCardIdRef.current = null;
      }
      setLastGrade((current) =>
        current?.logId === target.id ? null : current,
      );
      streamLogIdRef.current = null;
      // Leave the peek before removing its entry so the shared-trail
      // subscriber does not restore a clock the surface reset replaces.
      exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
      commitTrail(removeHistoryEntry(historyTrailRef.current, target.id));
      events.emit("review.undone", {
        cardId: target.card.cardId,
        rating: target.rating,
        sessionId: target.sessionId,
      });
      setReviewedInRun((count) => Math.max(0, count - 1));
      setForcedCardId(result.card.card_id);
      clearReturnedCard();
      resetCardSurface();
      if (result.session) {
        setState(result.session);
        if (result.session.session.status !== "active") {
          await load();
        }
      } else {
        await load();
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not undo the grade.",
      );
    } finally {
      peekActionBusyRef.current = false;
      setPeekActionBusy(false);
    }
  }

  function setPeekFlagValue(value: number) {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      const result = await client.setCardFlag(target, { flag: value });
      if (value > 0) {
        rememberLastFlag(value);
      }
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, flag: result.flag } : current,
      );
    });
  }

  function setPeekBuried(next: boolean) {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      if (next) {
        await client.buryCard(target);
      } else {
        await client.unburyCard(target);
      }
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, buried: next } : current,
      );
    });
  }

  function setPeekSuspended(next: boolean) {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      if (next) {
        await client.suspendCard(target);
      } else {
        await client.unsuspendCard(target);
      }
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, suspended: next } : current,
      );
    });
  }

  function resetPeekCard() {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      await client.resetCard(target);
      if (isCurrentPeekEntry(entryId)) {
        setChangeNotice("Card reset to new.");
      }
    });
  }

  function setPeekImportance(tier: "a" | "b" | "c" | null) {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      const updated = await client.setCardImportance(target, { tier });
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, importance: updated } : current,
      );
    });
  }

  function setPeekRetention(value: number | null) {
    const target = peekCardId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      const updated = await client.setCardRetention(target, { retention: value });
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, retention: updated } : current,
      );
    });
  }

  function editPeekNote() {
    requestNoteEdit(peekNoteId);
  }

  function togglePeekMarked() {
    const target = peekState?.note;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    const marked = target.tags.includes("marked");
    void runPeekAction(async () => {
      const result = await client.setNoteMarked(target.note_id, { marked: !marked });
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current && current.note?.note_id === target.note_id
          ? { ...current, note: { ...current.note, tags: result.tags } }
          : current,
      );
    });
  }

  function buryPeekNote() {
    if (!peekNoteId) {
      return;
    }
    const target = peekNoteId;
    const entryId = peekEntryIdRef.current;
    void runPeekAction(async () => {
      await client.buryNote(target);
      if (isCurrentPeekEntry(entryId)) {
        setChangeNotice("Note buried.");
      }
    });
  }

  function togglePeekNoteSuspended() {
    const target = peekNoteId;
    const entryId = peekEntryIdRef.current;
    if (!target) {
      return;
    }
    const next = !(peekState?.suspended ?? false);
    void runPeekAction(async () => {
      if (next) {
        await client.suspendNote(target);
      } else {
        await client.unsuspendNote(target);
      }
      if (!isCurrentPeekEntry(entryId)) {
        return;
      }
      setPeekState((current) =>
        current ? { ...current, suspended: next } : current,
      );
    });
  }

  function deletePeekCard() {
    const target = peekCardId;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      await client.deleteCard(target);
      const nextTrail = removeHistoryCard(historyTrailRef.current, target);
      commitTrail(nextTrail);
      if (peekIndexRef.current !== null) {
        if (nextTrail.length === 0) {
          exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
        } else {
          const index = peekIndexRef.current;
          commitPeekIndex(Math.min(index, nextTrail.length - 1));
        }
      }
      setChangeNotice("Card deleted.");
      events.emit("cards.changed", {});
    });
  }

  function deletePeekNote() {
    const target = peekState?.note;
    if (!target) {
      return;
    }
    void runPeekAction(async () => {
      await client.deleteNote(target.note_id);
      const nextTrail = historyTrailRef.current.filter(
        (entry) => entry.card.content.note_id !== target.note_id,
      );
      commitTrail(nextTrail);
      setChangeNotice("Note deleted.");
      events.emit("note.deleted", { noteId: target.note_id });
      events.emit("cards.changed", {});
      if (peekIndexRef.current !== null) {
        if (nextTrail.length === 0) {
          exitPeekRef.current({ restoreTimer: false, restoreFocus: false });
        } else {
          const index = peekIndexRef.current;
          commitPeekIndex(Math.min(index, nextTrail.length - 1));
        }
      }
    });
  }

  function openPeekDeckOptions() {
    const target = peekState?.note;
    if (!target) {
      return;
    }
    events.emit("deck.optionsWindowRequested", {
      deckId: target.deck_id,
      panelId: instance.id,
    });
  }

  function explainPeekCard() {
    const card = peekEntry?.card;
    if (!card) {
      return;
    }
    events.emit("assistant.openRequested", {
      prompt: EXPLAIN_CARD_PROMPT,
      context: {
        kind: "review_card",
        noteId: card.content.note_id,
        cardId: card.cardId,
        deckId: peekState?.note?.deck_id ?? null,
        label: `${card.content.note_type_name} · ${card.content.template_name}`,
      },
    });
  }

  function rewritePeekCard() {
    const card = peekEntry?.card;
    if (!card) {
      return;
    }
    events.emit("assistant.openRequested", {
      prompt: REWRITE_CARD_PROMPT,
      context: {
        kind: "review_card",
        noteId: card.content.note_id,
        cardId: card.cardId,
        deckId: peekState?.note?.deck_id ?? null,
        label: `${card.content.note_type_name} · ${card.content.template_name}`,
      },
    });
  }

  function openPeekNoteTypePicker() {
    if (!peekEntry || !peekNoteId) {
      return;
    }
    void openNoteTypePicker(
      {
        noteId: peekNoteId,
        selectedKey: peekEntry.card.content.note_type,
      },
      "peek",
    );
  }

  function openPeekDeckPicker() {
    if (!peekNoteId) {
      return;
    }
    void openDeckPicker(
      {
        noteId: peekNoteId,
        currentDeckId: peekState?.note?.deck_id ?? null,
      },
      "peek",
    );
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

  async function createCopy(source: NoteOut | null = note) {
    if (!source || actionBusy) {
      return;
    }
    setActionBusy(true);
    setError(null);
    try {
      const created = await client.createNote({
        note_type: source.note_type,
        deck_id: source.deck_id,
        fields: { ...source.fields },
        options: source.options.map((option) => ({
          option_id: option.option_id,
          text: option.text,
          is_correct: option.is_correct,
        })),
        tags: [...source.tags],
        importance_tier: source.importance_tier,
      });
      events.emit("cards.changed", {});
      primeNoteEditor(created);
      events.emit("note.editRequested", { noteId: created.note_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy the note.");
    } finally {
      setActionBusy(false);
    }
  }

  const scopeControls = (
    <span className={styles.scopeChip} data-testid="review-scope">
      {deckScope.deckId ? `Deck: ${deckScope.label}` : "All decks"}
      {deckScope.deckId ? (
        <button
          className={styles.linkButton}
          type="button"
          disabled={peeking}
          onClick={() => events.emit("review.requested", {})}
        >
          Show all
        </button>
      ) : null}
    </span>
  );

  const adHocControls = adHoc ? (
    <>
      <span className={styles.scopeChip} data-testid="review-adhoc-mode">
        {adHoc.mode === "cram"
          ? "Cram"
          : adHoc.mode === "forced"
            ? "Forced review"
            : "Ad-hoc review"}
        {" · "}
        {adHoc.label}
      </span>
      {adHoc.mode === "cram" && (stream?.items.length ?? 0) === 0 ? (
        <button
          className={styles.ghost}
          type="button"
          onClick={cramAgain}
          disabled={peeking}
        >
          Cram again
        </button>
      ) : null}
      <button
        className={styles.ghost}
        type="button"
        onClick={exitAdHoc}
        disabled={busy || peeking}
      >
        Exit
      </button>
    </>
  ) : null;

  const statsButton = (
    <button
      className={`${styles.ghost} ${statsOpen ? styles.statsActive : ""}`}
      type="button"
      aria-pressed={statsOpen}
      onClick={() => {
        const next = !statsOpen;
        setStatsOpen(next);
        persistStatsOpen(next);
        if (next) {
          // Retrievability is a forecast; refresh it when the rail opens.
          setStatsRefreshKey((key) => key + 1);
        }
      }}
    >
      Stats
    </button>
  );

  const presentationButtons = (
    <>
      <button
        className={`${styles.ghost} ${surfacePresentation === "focus" ? styles.statsActive : ""}`}
        type="button"
        aria-pressed={surfacePresentation === "focus"}
        aria-keyshortcuts="O"
        title="Focus mode (O)"
        data-testid="review-focus-mode"
        onClick={() =>
          setPresentationMode((current) => togglePresentation(current, "focus"))
        }
      >
        Focus
      </button>
      <button
        className={`${styles.ghost} ${surfacePresentation === "theater" ? styles.statsActive : ""}`}
        type="button"
        aria-pressed={surfacePresentation === "theater"}
        aria-keyshortcuts="T"
        title="Theater mode (T)"
        data-testid="review-theater-mode"
        onClick={() =>
          setPresentationMode((current) =>
            togglePresentation(current, "theater"),
          )
        }
      >
        Theater
      </button>
    </>
  );

  const guestBanner = guest ? (
    <span className={styles.scopeChip} data-testid="review-guest-banner">
      Guest review · {TRAIL_MODE_LABELS[guest.mode]} · Card {guest.index + 1} of{" "}
      {guest.items.length}
      <button
        className={styles.linkButton}
        type="button"
        data-testid="review-guest-end"
        disabled={busy}
        onClick={() => finishGuestBatchRef.current()}
      >
        End batch
      </button>
    </span>
  ) : null;

  const guestNoticeElement = guestNotice ? (
    <div
      className={styles.reviewNotice}
      role="status"
      data-testid="review-guest-notice"
    >
      {guestNotice}
      <button
        className={styles.linkButton}
        type="button"
        aria-label="Dismiss guest review notice"
        onClick={() => setGuestNotice(null)}
      >
        Dismiss
      </button>
    </div>
  ) : null;

  const guestLimitPromptElement =
    guestLimitPrompt !== null ? (
      <div
        className={styles.reviewNotice}
        role="alert"
        data-testid="review-guest-limit"
      >
        Daily limit reached. Continue the remaining cards as Forced?
        <button
          className={styles.linkButton}
          type="button"
          data-testid="review-guest-limit-continue"
          disabled={busy}
          onClick={continueGuestAsForced}
        >
          Continue as Forced
        </button>
        <button
          className={styles.linkButton}
          type="button"
          data-testid="review-guest-limit-stop"
          disabled={busy}
          onClick={stopGuestFromLimit}
        >
          Stop
        </button>
      </div>
    ) : null;

  if (loading) {
    return (
      <ReviewPresentationSurface
        mode={surfacePresentation}
        preferences={theaterPreferences}
        rootRef={reviewRootRef}
        ariaLabel={instance.title}
        onExit={() => setPresentationMode("normal")}
      >
        <p>Loading review…</p>
      </ReviewPresentationSurface>
    );
  }

  if (!item) {
    const completed =
      completedSession !== null ||
      reviewCompleted(mode, state, reviewedInRun);
    const emptyMessage = emptyReviewMessage(mode, state, deckScope, adHoc);
    return (
      <ReviewPresentationSurface
        mode={surfacePresentation}
        preferences={theaterPreferences}
        rootRef={reviewRootRef}
        ariaLabel={instance.title}
        onExit={() => setPresentationMode("normal")}
      >
        <header className={styles.header}>
          <div>
            <h1>Review</h1>
            {completed ? null : (
              <p className={styles.muted}>{emptyMessage}</p>
            )}
          </div>
          <div className={styles.actions}>
            {adHoc ? adHocControls : mode === "stream" ? scopeControls : null}
            {presentationButtons}
            <HelpButton
              topic="review"
              subject="Review"
              hint="Show answer, rate with 1–4, undo the last grade, and open the card actions menu."
            />
          </div>
        </header>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {guestNoticeElement}
        <div className={styles.main}>
          {completed ? (
            <ReviewEndScreen
              mode={completedSession ? "session" : mode}
              state={completedSession ?? state}
              adHoc={adHoc}
              deckScope={deckScope}
              deckLabel={deckLabel}
              reviewedInRun={reviewedInRun}
              onBack={returnToOverview}
            />
          ) : (
            <article className={styles.card}>
              <div className={styles.cardBody}>
                <div className={styles.emptyBody} data-testid="review-empty">
                  <p className={styles.muted}>{emptyMessage}</p>
                </div>
              </div>
            </article>
          )}
        </div>
      </ReviewPresentationSurface>
    );
  }

  // Progress is reported as what is still pending, not as the in-session
  // review count: a member may have been satisfied outside the set. A grade
  // waiting on Next card already counts, so its queue state supplies these.
  const progressState = pendingAdvance?.sessionState ?? state;
  const headerCounts =
    mode === "session" && progressState
      ? describeSessionCounts(progressState.counts)
      : stream
        ? describeStreamCounts(stream.counts)
        : "";
  const importanceTier = cardImportance?.tier ?? item?.importanceTier ?? "c";
  const importanceLabel =
    cardImportance?.label ?? formatImportanceLabel(importanceLabels, importanceTier);
  const importanceValue = cardImportance?.value ?? item?.importanceValue;
  // A paused card shows the state the rating just produced, not the state it
  // was served in; the held queue update carries the post-review card.
  const cardState =
    (paused
      ? progressState?.items.find((entry) => entry.card_id === item?.cardId)
          ?.state
      : undefined) ?? item.state;
  const propertiesNoteImportance = (() => {
    const tier = note?.importance_tier;
    if (!note || !tier) {
      return null;
    }
    const entry = importanceLabels.find((label) => label.tier === tier);
    return {
      note_id: note.note_id,
      tier,
      label: entry?.label ?? tier.toUpperCase(),
      value: entry?.value ?? 0,
      source: "note" as const,
    };
  })();
  const propertiesRetention =
    cardRetention && cardRetention.source === "card"
      ? cardRetention.retention
      : null;
  const propertiesDeckLabel = note
    ? deckLabel(note.deck_id) ?? "Deck"
    : "Choose a deck…";
  const propertiesOverridingCards = note
    ? note.cards.filter((entry) => entry.importance_source === "card").length
    : 0;
  const propertiesTotalCards = note?.cards.length ?? 0;
  // Past-card values mirror the live derivations but read the peek snapshot;
  // while it loads the trail entry supplies the card-only facts.
  const peekNote = peekState?.note ?? null;
  const peekFlagValue = peekState?.flag ?? 0;
  const peekBuried = peekState?.buried ?? false;
  const peekSuspended = peekState?.suspended ?? false;
  const peekImportanceTier =
    peekState?.importance?.tier ?? peekEntry?.card.importanceTier ?? "c";
  const peekImportanceLabel =
    peekState?.importance?.label ??
    formatImportanceLabel(importanceLabels, peekImportanceTier);
  const peekRetention =
    peekState?.retention && peekState.retention.source === "card"
      ? peekState.retention.retention
      : null;
  const peekNoteImportance = (() => {
    const tier = peekNote?.importance_tier;
    if (!peekNote || !tier) {
      return null;
    }
    const entry = importanceLabels.find((label) => label.tier === tier);
    return {
      note_id: peekNote.note_id,
      tier,
      label: entry?.label ?? tier.toUpperCase(),
      value: entry?.value ?? 0,
      source: "note" as const,
    };
  })();
  const peekDeckLabel = peekNote
    ? deckLabel(peekNote.deck_id) ?? "Deck"
    : "Choose a deck…";
  const peekOverridingCards = peekNote
    ? peekNote.cards.filter((entry) => entry.importance_source === "card").length
    : 0;
  const peekTotalCards = peekNote?.cards.length ?? 0;

  // One action slot for every repetition state. The rating row and the single
  // primary button share the same width and height; the card tools sit beside
  // it. The slot is anchored below the scrolling content, so it never moves.
  const ratingRow = revealed ? (
    <div
      className={`${styles.ratings} ${gradingStyles.grading} ${GRADING_STYLE_CLASS[gradingStyle]}`}
      data-testid="review-ratings"
      data-grading-style={gradingStyle}
    >
      {[1, 2, 3, 4].map((rating) => {
        const outcome = preview?.outcomes.find(
          (entry) => entry.rating === rating,
        );
        return (
          <button
            key={rating}
            className={styles.rating}
            type="button"
            data-rating={rating}
            data-grade-confirm={
              gradeFeedback?.rating === rating ? "true" : undefined
            }
            disabled={busy || gradeFeedback !== null}
            aria-keyshortcuts={ratingKeys[rating]}
            title={`${RATING_LABELS[rating]} (${ratingKeys[rating]})`}
            onClick={() => void submit(rating)}
          >
            <span>{RATING_LABELS[rating]}</span>
            <small>
              {outcome ? formatInterval(outcome.interval_seconds) : ""}
            </small>
          </button>
        );
      })}
    </div>
  ) : null;
  const primaryAction = peeking ? (
    <button
      className={`${styles.primary} ${styles.actionButton}`}
      type="button"
      data-testid="review-peek-return"
      data-action="true"
      aria-keyshortcuts="Escape"
      title="Return to the current card (Escape)"
      onClick={() => exitPeek()}
    >
      <span>Return to current card</span>
    </button>
  ) : gradeFeedback !== null && ratingRow !== null ? (
    ratingRow
  ) : paused ? (
    <button
      ref={nextCardRef}
      className={`${styles.primary} ${styles.actionButton}`}
      type="button"
      data-testid="review-next"
      data-action="true"
      aria-keyshortcuts="Space Enter"
      title="Next card (Space or Enter)"
      disabled={busy}
      onClick={() => void resumeFromPause()}
    >
      <span>Next card</span>
    </button>
  ) : ratingRow !== null ? (
    ratingRow
  ) : isMultipleChoice && !mcFreeRecall ? (
    <button
      ref={showAnswerRef}
      className={`${styles.primary} ${styles.actionButton}`}
      type="button"
      data-action="true"
      disabled={
        busy || selectedOptionIds.length === 0 || presentation === null
      }
      onClick={submitSelection}
    >
      <span>Show answer</span>
    </button>
  ) : (
    <button
      ref={showAnswerRef}
      className={`${styles.primary} ${styles.actionButton}`}
      type="button"
      data-action="true"
      onClick={() => setRevealed(true)}
    >
      <span>Show answer</span>
    </button>
  );

  const cardTools = (
    <Fragment key="live">
      <FlagButton
        ref={flagButtonRef}
        value={flag}
        open={flagOpen}
        onOpenChange={(open) => {
          if (open) {
            setPropertiesOpen(false);
            setActionsOpen(false);
          }
          setFlagOpen(open);
        }}
        triggerRef={flagTriggerRef}
        onChange={(value) => void setCardFlagValue(value)}
        disabled={!cardId}
        busy={busy || actionBusy}
        placement="above"
      />
      <CardPropertiesMenu
        open={propertiesOpen}
        triggerRef={propertiesTriggerRef}
        busy={busy || actionBusy || propertiesLoading || changeBusy}
        retention={propertiesRetention}
        retentionMixed={false}
        retentionOptions={retentionOptions}
        importance={importanceTier}
        importanceLabels={importanceLabels}
        noteImportance={propertiesNoteImportance}
        overridingCards={propertiesOverridingCards}
        totalCards={propertiesTotalCards}
        noteTypeName={item.content.note_type_name}
        deckLabel={propertiesDeckLabel}
        cardTypeLabel={item.content.template_name}
        focusRow={propertiesFocusRow}
        onFocusRowDone={() => setPropertiesFocusRow(null)}
        initialFocus={propertiesInitialFocus}
        onInitialFocusDone={() => setPropertiesInitialFocus(null)}
        onToggle={() => void togglePropertiesMenu()}
        onClose={closePropertiesMenu}
        onRetention={(value) => {
          setPropertiesOpen(false);
          void setCardRetentionValue(value);
        }}
        onImportance={(value) => {
          setPropertiesOpen(false);
          void setCardImportanceValue(value);
        }}
        onOpenNoteType={() => {
          if (!item) {
            return;
          }
          void openNoteTypePicker(
            {
              noteId: item.content.note_id,
              selectedKey: item.content.note_type,
            },
            "live",
          );
        }}
        onOpenDeck={() => {
          if (!item) {
            return;
          }
          void openDeckPicker(
            {
              noteId: item.content.note_id,
              currentDeckId: note?.deck_id ?? null,
            },
            "live",
          );
        }}
        onOpenCardType={() => openNoteForTemplates(item?.content.note_id ?? null)}
      />
      <CardActionsMenu
        open={actionsOpen}
        onOpenChange={(open) => {
          if (open) {
            setPropertiesOpen(false);
            setFlagOpen(false);
          }
          setActionsOpen(open);
        }}
        initialTab={actionsReturnTab}
        onInitialTabApplied={() => setActionsReturnTab(null)}
        triggerRef={actionsTriggerRef}
        cardState={cardState}
        buried={buriedUntil !== null}
        suspended={cardSuspended}
        noteSuspended={cardSuspended}
        marked={note?.tags.includes("marked") ?? false}
        busy={busy || actionBusy}
        undoLabel={undoHint(lastGrade, RATING_LABELS)}
        onUndo={() => void undoGrade()}
        onBuryCard={() => {
          if (cardId) {
            void applyAction(() => client.buryCard(cardId), {
              skipCurrent: true,
            });
          }
        }}
        onSkipCard={() => {
          if (cardId) {
            setSkipDialogCardId(cardId);
          }
        }}
        skipDisabled={adHoc?.mode === "cram"}
        onResetCard={() => {
          if (cardId) {
            void applyAction(() => client.resetCard(cardId), {
              skipCurrent: true,
            });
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
        onOpenReschedule={() => void openRescheduleFor(cardId)}
        onToggleSuspend={() => void toggleSuspendCard()}
        onReviewHistory={() => historyShortcutRef.current()}
        onEdit={() => requestNoteEdit(noteId)}
        onToggleMarked={() => void toggleMarked()}
        onBuryNote={() => {
          if (noteId) {
            void applyAction(() => client.buryNote(noteId), { skipNote: true });
          }
        }}
        onToggleNoteSuspended={() => void toggleSuspendNote()}
        onCreateCopy={() => void createCopy()}
        onExplain={() => {
          events.emit("assistant.openRequested", {
            prompt: EXPLAIN_CARD_PROMPT,
            context: {
              kind: "review_card",
              noteId: item.content.note_id,
              cardId: item.cardId,
              deckId: note?.deck_id ?? null,
              label: `${item.content.note_type_name} · ${item.content.template_name}`,
            },
          });
        }}
        onRewrite={() => {
          events.emit("assistant.openRequested", {
            prompt: REWRITE_CARD_PROMPT,
            context: {
              kind: "review_card",
              noteId: item.content.note_id,
              cardId: item.cardId,
              deckId: note?.deck_id ?? null,
              label: `${item.content.note_type_name} · ${item.content.template_name}`,
            },
          });
        }}
        cardId={cardId}
        noteGuid={note?.guid ?? null}
        onCopyCardId={() => copyIdentifier(cardId, "Card ID")}
        onCopyNoteGuid={() => copyIdentifier(note?.guid ?? null, "Note GUID")}
        onDeckOptions={note ? openDeckOptionsFromMenu : null}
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
    </Fragment>
  );

  // The same trio while comparing a past card: ratings stay locked, but every
  // card and note action targets the stored card, not the live one.
  const peekUndoLabel =
    guest !== null || guestStarting || adHoc?.mode === "cram"
      ? null
      : peekUndoHint(peekEntry, historyTrail, RATING_LABELS);
  const peekTools = peekEntry ? (
    <Fragment key="peek">
      <FlagButton
        ref={peekFlagButtonRef}
        value={peekFlagValue}
        open={peekFlagOpen}
        onOpenChange={(open) => {
          if (open) {
            setPeekPropertiesOpen(false);
            setPeekActionsOpen(false);
          }
          setPeekFlagOpen(open);
        }}
        triggerRef={peekFlagTriggerRef}
        onChange={(value) => setPeekFlagValue(value)}
        disabled={!peekState}
        busy={peekActionBusy}
        placement="above"
      />
      <CardPropertiesMenu
        open={peekPropertiesOpen}
        triggerRef={peekPropertiesTriggerRef}
        busy={peekActionBusy || peekStateLoading || changeBusy}
        retention={peekRetention}
        retentionMixed={false}
        retentionOptions={retentionOptions}
        importance={peekImportanceTier}
        importanceLabels={importanceLabels}
        noteImportance={peekNoteImportance}
        overridingCards={peekOverridingCards}
        totalCards={peekTotalCards}
        noteTypeName={peekEntry.card.content.note_type_name}
        deckLabel={peekDeckLabel}
        cardTypeLabel={peekEntry.card.content.template_name}
        focusRow={peekPropertiesFocusRow}
        onFocusRowDone={() => setPeekPropertiesFocusRow(null)}
        initialFocus={peekPropertiesInitialFocus}
        onInitialFocusDone={() => setPeekPropertiesInitialFocus(null)}
        onToggle={() => void togglePeekPropertiesMenu()}
        onClose={closePeekPropertiesMenu}
        onRetention={(value) => {
          setPeekPropertiesOpen(false);
          setPeekRetention(value);
        }}
        onImportance={(value) => {
          setPeekPropertiesOpen(false);
          setPeekImportance(value);
        }}
        onOpenNoteType={openPeekNoteTypePicker}
        onOpenDeck={openPeekDeckPicker}
        onOpenCardType={() =>
          openNoteForTemplates(peekEntry.card.content.note_id)
        }
      />
      <CardActionsMenu
        open={peekActionsOpen}
        onOpenChange={(open) => {
          if (open) {
            setPeekPropertiesOpen(false);
            setPeekFlagOpen(false);
          }
          setPeekActionsOpen(open);
        }}
        triggerRef={peekActionsTriggerRef}
        cardState={peekEntry.card.state}
        buried={peekBuried}
        suspended={peekSuspended}
        noteSuspended={peekSuspended}
        marked={peekNote?.tags.includes("marked") ?? false}
        busy={peekActionBusy || peekStateLoading}
        undoLabel={peekUndoLabel}
        onUndo={() => void undoPeekGrade()}
        onBuryCard={() => setPeekBuried(!peekBuried)}
        onSkipCard={() => {}}
        skipDisabled
        skipDisabledReason="Skip applies to the live review card."
        onResetCard={resetPeekCard}
        onDeleteCard={deletePeekCard}
        onOpenReschedule={() =>
          void openRescheduleFor(peekEntry.card.cardId)
        }
        onToggleSuspend={() => setPeekSuspended(!peekSuspended)}
        onReviewHistory={() => historyShortcutRef.current()}
        onEdit={editPeekNote}
        onToggleMarked={togglePeekMarked}
        onBuryNote={buryPeekNote}
        onToggleNoteSuspended={togglePeekNoteSuspended}
        onCreateCopy={() => void createCopy(peekNote)}
        onExplain={explainPeekCard}
        onRewrite={rewritePeekCard}
        cardId={peekEntry.card.cardId}
        noteGuid={peekNote?.guid ?? null}
        onCopyCardId={() => copyIdentifier(peekEntry.card.cardId, "Card ID")}
        onCopyNoteGuid={() =>
          copyIdentifier(peekNote?.guid ?? null, "Note GUID")
        }
        onDeckOptions={peekNote ? openPeekDeckOptions : null}
        onDeleteNote={deletePeekNote}
      />
    </Fragment>
  ) : null;

  const footerTimer = presetOptions?.show_timer ? (
    <p className={styles.footerTimer}>
      <ReviewTimer
        key={timerEpoch}
        shownAt={shownAtRef.current}
        frozenMs={timerFrozenMs}
      />
    </p>
  ) : null;

  // Every presentation mode uses the same slim chrome: the card fills the
  // surface and the status meta and timer dock along the action row's bottom
  // edge, for the live card, a peeked card, and with the stats sidebar open.
  const displayedState =
    peeking && peekEntry ? peekEntry.card.state : cardState;
  const displayedImportanceLabel =
    peeking && peekEntry ? peekImportanceLabel : importanceLabel;
  const displayedImportanceValue =
    peeking && peekEntry ? peekState?.importance?.value : importanceValue;
  // The color carries the meaning, so the dock drops the word "Importance".
  const dockMeta = (
    <p
      className={`${styles.cardMeta} ${styles.cardMetaDock}`}
      data-testid="review-card-meta"
    >
      <span className={STATE_CLASSES[displayedState]}>
        {STATE_LABELS[displayedState] ?? `State ${displayedState}`}
      </span>
      {" · "}
      <span className={styles.cardMetaImportance}>
        {displayedImportanceLabel}
        {displayedImportanceValue === undefined
          ? ""
          : ` (${displayedImportanceValue.toFixed(1)})`}
      </span>
    </p>
  );

  const actionBar = (
    <ReviewActionBar
      primary={primaryAction}
      tools={peeking ? peekTools : cardTools}
      withSidebar={statsOpen && !peeking}
      styleClassName={GRADING_STYLE_CLASS[gradingStyle]}
      gradingStyle={gradingStyle}
      dockStart={dockMeta}
      dockEnd={footerTimer}
    />
  );

  const historyFooter = (
    <div className={styles.cardColumn}>
      <ReviewHistoryFooter
        trailLength={historyTrail.length}
        peekIndex={peekIndex}
        canOlder={canStepHistory(peekIndex, historyTrail.length, "older")}
        canNewer={canStepHistory(peekIndex, historyTrail.length, "newer")}
        onOlder={() => stepPeek("older")}
        onNewer={() => stepPeek("newer")}
      />
    </div>
  );
  const peekControls = peeking ? (
    <ReviewPeekControls side={peekSide} onSideChange={commitPeekSide} />
  ) : null;

  const headerCountSegments =
    mode === "stream" && stream ? streamCountSegments(stream.counts) : null;
  const headerCountsLine = headerCountSegments ? (
    <p className={styles.muted}>
      {headerCountSegments.map((segment, index) => (
        <span key={segment.tone}>
          {index > 0 ? (
            <span className={styles.countSeparator}> · </span>
          ) : null}
          <span className={STREAM_COUNT_CLASSES[segment.tone]}>
            {segment.value} {segment.label}
          </span>
        </span>
      ))}
    </p>
  ) : (
    <p className={styles.muted}>{headerCounts}</p>
  );

  return (
    <ReviewPresentationSurface
      mode={surfacePresentation}
      preferences={theaterPreferences}
      rootRef={reviewRootRef}
      ariaLabel={instance.title}
      deckId={note?.deck_id}
      slimChrome
      onExit={() => setPresentationMode("normal")}
    >
      {peeking ? null : (
      <header
        className={`${styles.headerOverlay} ${headerExpanded ? styles.headerOverlayOpen : ""}`}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") {
            setHeaderExpanded(true);
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "touch") {
            return;
          }
          const doc = event.currentTarget.ownerDocument;
          if (!event.currentTarget.contains(doc.activeElement)) {
            setHeaderExpanded(false);
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setHeaderExpanded(false);
          }
        }}
      >
        <button
          type="button"
          className={styles.overlayChip}
          aria-expanded={headerExpanded}
          aria-controls={headerControlsId}
          onPointerEnter={(event) => {
            if (event.pointerType !== "touch") {
              setHeaderExpanded(true);
            }
          }}
          aria-label={
            headerCounts
              ? `${headerCounts}. ${headerExpanded ? "Hide" : "Show"} review controls`
              : `${headerExpanded ? "Hide" : "Show"} review controls`
          }
          title={headerCounts || "Review controls"}
          onClick={() => setHeaderExpanded((open) => !open)}
        >
          <span className={styles.overlayChipCounts} aria-hidden="true">
            {headerCountSegments
              ? headerCountSegments.map((segment) => (
                  <span
                    key={segment.tone}
                    className={STREAM_COUNT_CLASSES[segment.tone]}
                  >
                    {segment.value} {segment.label}
                  </span>
                ))
              : headerCounts || "Review"}
          </span>
          <span className={styles.overlayChevron} aria-hidden="true">
            ▾
          </span>
        </button>
        {headerExpanded ? (
          <div
            className={styles.overlayBar}
            id={headerControlsId}
            role="region"
            aria-label="Review controls"
          >
            <h1>Review</h1>
            <span className={styles.overlayRule} aria-hidden="true" />
            <div className={styles.headerMeta}>
              {headerCountsLine}
              {cramPractice ? (
                <p className={styles.muted} data-testid="review-cram-practice">
                  Practice only — schedule unchanged.
                </p>
              ) : null}
            </div>
            <div
              className={styles.actions}
              onClick={(event) => {
                // A pointer click collapses the overlay so it stops covering
                // the card; keyboard activation leaves it open for focus.
                if (event.detail > 0) {
                  setHeaderExpanded(false);
                }
              }}
            >
              {guest ? (
                guestBanner
              ) : mode === "session" ? (
                <>
                  <button className={styles.ghost} type="button" onClick={() => void lifecycle("pause")} disabled={busy || peeking}>
                    Pause
                  </button>
                  <button className={styles.ghost} type="button" onClick={() => void lifecycle("end")} disabled={busy || peeking}>
                    End session
                  </button>
                  <button className={styles.ghost} type="button" onClick={skip} disabled={busy || peeking}>
                    Skip
                  </button>
                </>
              ) : adHoc ? (
                adHocControls
              ) : (
                scopeControls
              )}
              {peeking ? null : statsButton}
              {presentationButtons}
              <HelpButton
                topic="review"
                subject="Review"
                hint="Show answer, rate with 1–4, use O/T for Focus and Theater, F for flags, S for stats, P/M for the card tools, and open the card actions menu."
              />
            </div>
          </div>
        ) : null}
      </header>
      )}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {changeNotice ? (
        <p className={styles.reviewNotice} role="status" data-testid="review-change-notice">
          {changeNotice}
        </p>
      ) : null}
      {guestLimitPromptElement}
      {guestNoticeElement}
      {reminder ? <p className={styles.warning}>{reminder}</p> : null}
      <div className={styles.content}>
        <>
        {peeking && peekEntry ? (
          <span
            className={styles.srOnly}
            role="status"
            aria-live="polite"
            data-testid="review-peek-announcement"
          >
            Past card {(peekIndex ?? 0) + 1} of {historyTrail.length}
            {RATING_LABELS[peekEntry.rating]
              ? ` · rated ${RATING_LABELS[peekEntry.rating]}`
              : ""}{" "}
            · {peekSide === "front" ? "question side" : "answer side"} · past
            card
          </span>
        ) : null}
        <div className={styles.main}>
        {peeking && peekEntry ? (
          <ReviewPeekCard
            entry={peekEntry}
            side={peekSide}
            position={(peekIndex ?? 0) + 1}
            total={historyTrail.length}
            ratingLabel={RATING_LABELS[peekEntry.rating] ?? null}
            articleRef={peekArticleRef}
            controls={peekControls}
            footer={historyFooter}
            formatting={peekInlineFormatting}
            onContextMenu={openSelectionContextMenu}
            onDoubleClick={openImageFromDoubleClick}
            onClick={openImageFromClick}
          />
        ) : (
        <article className={`${styles.card} card ${styles.cardScope}`}>
        <style>{cardCss}</style>
        <div
          className={styles.cardBody}
          data-testid="review-card-body"
          ref={setCardBodyElement}
          onClick={openImageFromClick}
          onDoubleClick={(event) => {
            if (openImageFromDoubleClick(event)) {
              return;
            }
            if (
              !pronounce.enabled ||
              !(event.ctrlKey || event.metaKey) ||
              isIgnoredPronunciationTarget(event.target)
            ) {
              return;
            }
            const word = wordAtPoint(
              event.currentTarget,
              event.clientX,
              event.clientY,
            );
            if (word === null) {
              return;
            }
            event.preventDefault();
            pronounce.speak(word);
          }}
          onContextMenu={openSelectionContextMenu}
          onClickCapture={(event) => {
            if (
              !pronounce.enabled ||
              !(event.ctrlKey || event.metaKey) ||
              !(event.target instanceof Element)
            ) {
              return;
            }
            if (event.target.closest("a") !== null) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
        <div className={styles.cardColumn}>
        <div className={styles.cardTop}>
          <p className={styles.kicker}>
            {flag ? (
              <span
                className={`${styles.flagBadge} ${styles[`flag${flag}`]}`}
                title={`Flagged: ${flagLabel(flag)}`}
              >
                <FlagGlyph filled size={11} />
              </span>
            ) : null}
            <span
              className={styles.noteTypeName}
              title={item.content.note_type_name}
              aria-label={item.content.note_type_name}
            >
              {truncateNoteTypeName(item.content.note_type_name)}
            </span>
            <span className={styles.kickerRest}>
              {" · "}
              {item.content.template_name}
              {buriedUntil ? ` · buried until ${buriedUntil}` : ""}
              {cardSuspended ? " · suspended" : ""}
            </span>
          </p>
        </div>
        <div className={styles.sheet} data-testid="review-card-sheet">
        <div className={styles.sheetInner} data-testid="review-card-column">
        {isImageOcclusion && occlusion ? (
          <section
            className={styles.fieldRow}
            data-field-role={revealed ? "answer" : "question"}
          >
            <div className={styles.fieldLabel}>
              {revealed ? "Answer" : "Question"}
            </div>
            <div data-card-side={revealed ? "back" : "front"}>
              <OcclusionCard
                content={occlusion}
                revealed={revealed}
                className={styles.question}
              />
            </div>
          </section>
        ) : isMultipleChoice ? (
          revealed ? (
            <section className={styles.fieldRow} data-field-role="answer">
              <div className={styles.fieldLabel}>Answer</div>
              <div data-card-side="back">
                <TemplateSegments
                  segments={answerSegments}
                  choices={choiceRows}
                  mode="result"
                  selectedKeys={selectedOptionIds}
                  correctAnswers={correctAnswersText}
                  className={styles.templateBack}
                  zoomableImages
                  formatting={inlineCardFormatting}
                />
              </div>
              {mcFreeRecall ? null : (
                <p className={styles.answer} data-card-side="back">
                  {presentation?.is_correct ? "Correct" : "Incorrect"}
                </p>
              )}
            </section>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div data-card-side="front">
                <TemplateSegments
                  segments={frontSegments}
                  choices={choiceRows}
                  mode="select"
                  selection={multiSelect ? "multiple" : "single"}
                  selectedKeys={selectedOptionIds}
                  onSelectionChange={setSelectedOptionIds}
                  disabled={busy}
                  pending={!mcFreeRecall && presentation === null}
                  className={styles.question}
                  formatting={inlineCardFormatting}
                />
              </div>
            </section>
          )
        ) : !revealed ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={typedInputs}
                onTypedChange={changeTypedInput}
                onTypedEnter={() => setRevealed(true)}
                formatting={inlineCardFormatting}
                fieldFrame="question"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown
                  content={item.content.question}
                  formatting={inlineCardFormatting}
                />
              </div>
            </section>
          )
        ) : null}

        {revealed &&
        !isImageOcclusion &&
        !isMultipleChoice &&
        answerSegments.length === 0 ? (
          frontSegments.length > 0 ? (
            <div className={styles.question} data-card-side="front">
              <TemplateSegments
                segments={frontSegments}
                mode="static"
                typedValues={typedInputs}
                formatting={inlineCardFormatting}
                fieldFrame="question"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="question">
              <div className={styles.fieldLabel}>Question</div>
              <div className={styles.question} data-card-side="front">
                <CardMarkdown
                  content={item.content.question}
                  formatting={inlineCardFormatting}
                />
              </div>
            </section>
          )
        ) : null}

        {typedAnswer && !revealed ? (
          <input
            ref={typedInputRef}
            className={styles.typedInput}
            aria-label="Type the answer"
            autoFocus
            value={typedInput}
            onChange={(event) => setTypedInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setRevealed(true);
              }
            }}
          />
        ) : null}

        {revealed ? (
          isImageOcclusion || isMultipleChoice ? null : answerSegments.length > 0 ? (
            <div className={styles.answer} data-card-side="back">
              <TemplateSegments
                segments={answerSegments}
                mode="static"
                typedValues={typedInputs}
                onTypedChange={changeTypedInput}
                revealed
                typedCorrect={inlineTypedCorrect}
                zoomableImages
                formatting={inlineCardFormatting}
                fieldFrame="answer"
              />
            </div>
          ) : (
            <section className={styles.fieldRow} data-field-role="answer">
              <div className={styles.fieldLabel}>Answer</div>
              <div className={styles.answer} data-card-side="back">
                <CardMarkdown
                  content={item.content.answer}
                  zoomableImages
                  formatting={inlineCardFormatting}
                />
              </div>
            </section>
          )
        ) : null}
        {revealed && typedAnswer ? (
          <p className={styles.typedResult} data-card-side="back">
            Your answer: “{typedInput}” —{" "}
            {typedCorrect ? "Correct" : "Incorrect"}
          </p>
        ) : null}
        </div>
        </div>
        </div>
        </div>

        {historyFooter}
      </article>
        )}

        {statsOpen && !peeking ? (
          <aside className={styles.sidebar}>
            <ReviewStatsSidebar
              item={item}
              preview={preview}
              stats={stats}
              note={note}
              decks={decks}
              paused={paused}
            />
          </aside>
        ) : null}
      </div>
      </>
      </div>
      {actionBar}

      {noteTypePickerTarget && noteTypes ? (
        <NoteTypePickerDialog
          noteTypes={noteTypes}
          selectedKey={noteTypePickerTarget.selectedKey}
          onChoose={chooseNoteType}
          onClose={closeNoteTypePicker}
        />
      ) : null}

      {deckPickerOpen && deckPickerTarget ? (
        <DeckPickerDialog
          decks={decks}
          currentDeckId={deckPickerTarget.currentDeckId}
          initialDeckId={deckPickerInitialId}
          title="Change deck"
          submitLabel="Move"
          helpTopic="review"
          subject="review card deck"
          hint="Move this note to a deck."
          busy={changeBusy}
          canSubmit
          onConfirm={chooseDeck}
          onNewDeck={openNewDeckFromPicker}
          onClose={closeDeckPicker}
        />
      ) : null}

      {newDeckOpen ? (
        <NewDeckDialog
          decks={decks}
          onCreated={handleNewDeckCreated}
          onClose={closeNewDeck}
        />
      ) : null}

      {pendingTypeChange ? (
        <DialogFrame
          title="Change note type?"
          subject="note type change"
          hint="The note type decides which cards the note generates."
          helpTopic="note-types"
          testId="review-type-change-confirm"
          onClose={cancelTypeChange}
        >
          <p className={styles.confirmText}>
            Change this note to {pendingTypeChange.name}? Its cards are
            regenerated, so the card on screen may leave the current review.
          </p>
          <div className={styles.confirmActions}>
            <button
              className={styles.primary}
              type="button"
              disabled={changeBusy}
              onClick={() => void applyTypeChange()}
            >
              {changeBusy ? "Changing…" : "Change note type"}
            </button>
            <button
              className={styles.ghost}
              type="button"
              disabled={changeBusy}
              onClick={cancelTypeChange}
            >
              Cancel
            </button>
          </div>
        </DialogFrame>
      ) : null}

      {pendingDeckChange ? (
        <DialogFrame
          title="Move note?"
          subject="review card deck"
          hint="Moving a note changes the deck for all of its cards."
          helpTopic="decks"
          testId="review-deck-change-confirm"
          onClose={cancelDeckChange}
        >
          <p className={styles.confirmText}>
            Move this note to {pendingDeckChange.label}? The card may leave the
            current review.
          </p>
          <div className={styles.confirmActions}>
            <button
              className={styles.primary}
              type="button"
              disabled={changeBusy}
              onClick={() => void applyDeckChange()}
            >
              {changeBusy ? "Moving…" : "Move note"}
            </button>
            <button
              className={styles.ghost}
              type="button"
              disabled={changeBusy}
              onClick={cancelDeckChange}
            >
              Cancel
            </button>
          </div>
        </DialogFrame>
      ) : null}

      {rescheduleCard ? (
        <RescheduleDialog
          cards={[rescheduleCard]}
          onApply={(changes) => {
            const change = changes[0];
            if (change === undefined) {
              return;
            }
            void applyAction(
              () => client.rescheduleCard(rescheduleCard.cardId, change.body),
              { skipCurrent: true },
            );
          }}
          onApplyHistory={() => {
            void applyAction(
              () =>
                client.rescheduleCardsFromHistory([rescheduleCard.cardId]),
              { skipCurrent: true },
            );
          }}
          onClose={() => setRescheduleCard(null)}
        />
      ) : null}

      {skipDialogCardId ? (
        <SkipCardDialog
          onSkip={(count) => {
            const targetCardId = skipDialogCardId;
            setSkipDialogCardId(null);
            void applyAction(
              () => client.skipCard(targetCardId, { count }),
              { skipCurrent: true, reloadCurrent: true },
            );
          }}
          onClose={() => setSkipDialogCardId(null)}
        />
      ) : null}

      {imageViewer !== null ? (
        <MediaLinkViewer
          key={`${imageViewerRequestKey(imageViewer)}:${imageViewer.fitKey}`}
          variant="image"
          {...(imageViewer.kind === "library"
            ? { mediaId: imageViewer.mediaId }
            : { src: imageViewer.src })}
          label={imageViewer.label}
          naturalSize={{
            width: imageViewer.naturalWidth,
            height: imageViewer.naturalHeight,
          }}
          surfaceSize={imageViewer.surfaceSize}
          reviewOwned
          container={imageViewer.container}
          onClose={() => setImageViewer(null)}
        />
      ) : null}

      {caretMenu !== null ? (
        <CaretSymbolMenu
          x={caretMenu.x}
          y={caretMenu.y}
          container={reviewRootRef.current}
          layerZIndex={REVIEW_MENU_Z}
          busy={caretMenu.busy}
          testId="review-caret-symbol-menu"
          onInsert={(symbol) => {
            const target = caretMenu.target;
            if (caretMenu.busy) {
              return;
            }
            setCaretMenu((current) =>
              current !== null && !current.busy
                ? { ...current, busy: true }
                : current,
            );
            void Promise.resolve(target.insert(symbol)).finally(() => {
              setCaretMenu((latest) =>
                latest !== null && latest.busy === true ? null : latest,
              );
            });
          }}
          onClose={() => setCaretMenu(null)}
        />
      ) : null}

      {selectionMenu !== null ? (
        <ContextMenu
          x={selectionMenu.x}
          y={selectionMenu.y}
          label="Selection"
          container={reviewRootRef.current}
          layerZIndex={REVIEW_MENU_Z}
          testId="review-selection-menu"
          width={240}
          header={
            selectionMenu.formatting !== undefined ? (
              <SelectionFormatToolbar
                testId="selection-format-controls"
                active={selectionMenu.formatting.active}
                busy={selectionMenu.formatting.busy}
                onFormat={(format) => {
                  const formatting = selectionMenu.formatting;
                  if (formatting === undefined || formatting.busy) {
                    return;
                  }
                  setSelectionMenu((current) =>
                    current !== null &&
                    current.formatting !== undefined &&
                    !current.formatting.busy
                      ? {
                          ...current,
                          formatting: { ...formatting, busy: true },
                        }
                      : current,
                  );
                  void formatting.apply(format).finally(() => {
                    setSelectionMenu((latest) =>
                      latest !== null && latest.formatting?.busy === true
                        ? null
                        : latest,
                    );
                  });
                }}
                onInsertSymbol={(symbol) => {
                  const formatting = selectionMenu.formatting;
                  if (formatting === undefined || formatting.busy) {
                    return;
                  }
                  setSelectionMenu((current) =>
                    current !== null &&
                    current.formatting !== undefined &&
                    !current.formatting.busy
                      ? {
                          ...current,
                          formatting: { ...formatting, busy: true },
                        }
                      : current,
                  );
                  void formatting.replace(symbol).finally(() => {
                    setSelectionMenu((latest) =>
                      latest !== null && latest.formatting?.busy === true
                        ? null
                        : latest,
                    );
                  });
                }}
                onDismiss={() => setSelectionMenu(null)}
              />
            ) : undefined
          }
          onClose={() => setSelectionMenu(null)}
          items={[
            {
              label: "Make quick note",
              title: "Start a Quick Note with the selected text",
              testId: "review-make-quick-note",
              onSelect: () => {
                events.emit("fastAdd.openRequested", {
                  text: selectionMenu.selection.text,
                  deckId: note?.deck_id ?? null,
                  panelId: instance.id,
                });
              },
            },
            ...(pronounce.enabled
              ? [
                  {
                    label: "Pronounce",
                    disabled: !pronounce.available,
                    title:
                      pronounce.status?.hint ??
                      (pronounce.available
                        ? "Speak the selected text"
                        : "Pronunciation is unavailable."),
                    testId: "review-pronounce",
                    onSelect: () =>
                      pronounce.speak(selectionMenu.selection.text),
                  },
                ]
              : []),
            {
              label: "Copy",
              title: "Copy the selected text",
              testId: "review-copy-selection",
              onSelect: () => {
                const owner =
                  reviewRootRef.current?.ownerDocument ?? document;
                const win = owner.defaultView ?? window;
                const text = selectionMenu.selection.text;
                const hint = (message: string) =>
                  events.emit("status.hint", { text: message });
                if (copyTextToClipboard(owner, text)) {
                  hint("Selection copied");
                  return;
                }
                const clipboard = win.navigator.clipboard;
                if (!clipboard) {
                  hint("Could not copy the selection");
                  return;
                }
                void clipboard
                  .writeText(text)
                  .then(() => hint("Selection copied"))
                  .catch(() => hint("Could not copy the selection"));
              },
            },
          ]}
        />
      ) : null}
    </ReviewPresentationSurface>
  );
}
