/**
 * Floating Quick Find during repetitions (ADR 0248, ADR 0252).
 *
 * The window is shell-owned: it searches with the same path as Quick Search,
 * previews a card read-only, and lets the reviewer select one or many card
 * results. It never grades inline. A concise preflight explains which cards
 * the target Review pane can serve and in which mode, and only a confirmed
 * handoff passes an ID-only guest batch to that pane.
 *
 * Closing restores the reviewer's exact place. The handoff is emitted before
 * the close so the pane can take the Quick Find clock snapshot while it is
 * still open.
 */

import {
  FsrsCardsApiError,
  type BrowserRowOut,
  type CardOut,
  type NoteOut,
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
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { FloatingWindow } from "../FloatingWindow";
import { startGuestBatch } from "../guestBatch";
import type {
  GuestBatchMode,
  GuestMode,
  GuestSkipReason,
} from "../guestReview";
import { getMatchCase, subscribeMatchCase } from "../matchCase";
import { ownerWindowOf } from "../portalTarget";
import { getReviewLiveCard } from "../reviewLiveCard";
import type { PanelServices } from "../types";
import {
  getSearchPrefs,
  subscribeSearchPrefs,
  type SearchPrefs,
} from "../searchPreferences";
import { SearchFields } from "../SearchFields";
import type { QuickResult } from "../quickSearch/quickSearchResults";
import { CardPreviewWindow, type CardPreviewWindowState } from "./CardPreviewWindow";
import { QuickFindCard } from "./QuickFindCard";
import {
  buildQuickFindPreflight,
  unblockQuickFindCards,
  QUICK_FIND_SELECTION_CAP,
  type QuickFindPreflightRequest,
  type QuickFindPreflightResult,
} from "./quickFindPreflight";
import {
  clampQuickFindSplit,
  DEFAULT_QUICK_FIND_SPLIT,
  loadQuickFindSplit,
  MAX_QUICK_FIND_SPLIT,
  MIN_QUICK_FIND_SPLIT,
  QUICK_FIND_RESULTS_MIN_WIDTH,
  quickFindWindowSizePreference,
  saveQuickFindSplit,
} from "./quickFindPreferences";
import { useQuickFindSearch } from "./useQuickFindSearch";
import styles from "./QuickFind.module.css";

export interface QuickFindHandle {
  focusSearch(): void;
}

/**
 * The search, selection, and preview state to restore when Quick Find returns
 * from an editor it opened. Results re-run from the saved query.
 */
export interface QuickFindSnapshot {
  keyword: string;
  meaning: string;
  matchCase: boolean;
  selectedCardIds: string[];
  activeResultId: string | null;
  side: "front" | "back";
  previewCardId: string | null;
}

export interface QuickFindEditRequest {
  noteId: string;
  snapshot: QuickFindSnapshot;
}

export interface QuickFindWindowProps {
  services: PanelServices;
  /** An element in the owning document; the overlay portals into its body. */
  container: Element | null;
  targetReviewPanelId: string | null;
  /** Restores a session closed to open its note in the editor. */
  restore?: QuickFindSnapshot | null;
  /**
   * Opens the note in the Notes editor and remembers this window so closing
   * the editor reopens Quick Find where it left off.
   */
  onEditRequest?: (request: QuickFindEditRequest) => void;
  /**
   * `keepFocus` tells the shell not to restore the pre-Quick-Find opener: a
   * confirmed handoff already moved focus to the Review pane that owns the
   * guest batch.
   */
  onClose: (options?: { keepFocus?: boolean }) => void;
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

type CardQuickResult = Extract<QuickResult, { kind: "card" }>;

interface RowMenuState {
  x: number;
  y: number;
  index: number;
  result: QuickResult;
}

interface SplitDragState {
  startX: number;
  startWidth: number;
  bodyWidth: number;
}

type PreflightState =
  | { status: "closed" }
  | { status: "busy"; request: QuickFindPreflightRequest }
  | {
      status: "ready";
      request: QuickFindPreflightRequest;
      result: QuickFindPreflightResult;
    }
  | { status: "error"; request: QuickFindPreflightRequest; message: string };

const MODE_NAMES: Record<GuestMode, string> = {
  standard: "Standard",
  forced: "Forced",
  cram: "Cram",
};

const SKIP_REASON_ORDER: readonly GuestSkipReason[] = [
  "not due",
  "over limit",
  "reviewed today",
  "suspended",
  "buried",
  "live card",
  "missing",
];

/** Above the floating window's 160 so the row menu is never clipped. */
const ROW_MENU_Z_INDEX = 170;

function modeName(mode: GuestMode): string {
  return MODE_NAMES[mode];
}

function preflightModeLabel(result: QuickFindPreflightResult): string {
  if (result.mode === null) {
    return "No mode serves this card";
  }
  return result.requestedMode === "auto"
    ? `${modeName(result.mode)} (auto)`
    : modeName(result.mode);
}

/** Append ordered, unique ids and report how many the shared cap dropped. */
function appendSelection(
  current: readonly string[],
  additions: readonly string[],
): { ids: string[]; trimmed: number } {
  const seen = new Set(current);
  const ids = [...current];
  for (const cardId of additions) {
    if (!seen.has(cardId)) {
      seen.add(cardId);
      ids.push(cardId);
    }
  }
  const trimmed = Math.max(0, ids.length - QUICK_FIND_SELECTION_CAP);
  return { ids: ids.slice(0, QUICK_FIND_SELECTION_CAP), trimmed };
}

const selectionCapNotice = `Only the first ${QUICK_FIND_SELECTION_CAP} cards stay selected.`;

export const QuickFindWindow = forwardRef<
  QuickFindHandle,
  QuickFindWindowProps
>(function QuickFindWindow(
  { services, container, targetReviewPanelId, restore = null, onEditRequest, onClose },
  ref,
) {
  const { client, events } = services;
  const keywordRef = useRef<HTMLInputElement | null>(null);
  const resultIdRef = useRef(0);
  const preflightTokenRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const resultsPaneRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<SplitDragState | null>(null);
  const pendingRestoreRef = useRef<QuickFindSnapshot | null>(restore);

  const [keyword, setKeyword] = useState(() => restore?.keyword ?? "");
  const [meaning, setMeaning] = useState(() => restore?.meaning ?? "");
  const [matchCase, setMatchCaseState] = useState(
    () => restore?.matchCase ?? getMatchCase(),
  );
  const [searchPrefs, setSearchPrefs] = useState<SearchPrefs>(() =>
    getSearchPrefs(),
  );
  const [activeIndex, setActiveIndex] = useState(-1);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [side, setSide] = useState<"front" | "back">(
    () => restore?.side ?? "front",
  );
  const [split, setSplit] = useState(() => loadQuickFindSplit());
  const splitRef = useRef(split);
  splitRef.current = split;

  const [selectedCardIds, setSelectedCardIds] = useState<string[]>(
    () => restore?.selectedCardIds ?? [],
  );
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [searchRefreshToken, setSearchRefreshToken] = useState(0);
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  const [cardPreview, setCardPreview] =
    useState<CardPreviewWindowState | null>(null);
  const cardPreviewTokenRef = useRef(0);
  const [preflight, setPreflight] = useState<PreflightState>({
    status: "closed",
  });

  const search = useQuickFindSearch({
    client,
    keyword,
    meaning,
    matchCase,
    minSimilarity: searchPrefs.minSimilarity / 100,
    limit: QUICK_FIND_SELECTION_CAP,
    refreshToken: searchRefreshToken,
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

  const setPreviewCard = useCallback(
    (
      resultId: string,
      cardId: string,
      content: SessionCardContentOut,
      note: NoteOut | null,
      initialSide: "front" | "back" = "front",
    ) => {
      setPreview({ status: "card", resultId, cardId, content, note });
      setSide(initialSide);
    },
    [],
  );

  const loadCard = useCallback(
    async (
      resultId: string,
      cardId: string,
      note: NoteOut | null,
      initialSide: "front" | "back" = "front",
    ): Promise<void> => {
      const token = ++resultIdRef.current;
      setPreview({ status: "loading", resultId });
      try {
        // Content is read-only and independent of scheduling eligibility, so
        // suspended and buried cards remain previewable; only the handoff
        // uses the review queues.
        const content = await client.getReviewCardContent(cardId);
        if (token !== resultIdRef.current) {
          return;
        }
        setPreviewCard(resultId, cardId, content, note, initialSide);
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
    async (
      result: QuickResult,
      options?: { side?: "front" | "back"; cardId?: string | null },
    ): Promise<void> => {
      const initialSide = options?.side ?? "front";
      if (result.kind === "card") {
        const note = await client.getNote(result.noteId).catch(() => null);
        await loadCard(result.id, result.cardId, note, initialSide);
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
        const preferred =
          options?.cardId != null
            ? note.cards.find((card) => card.card_id === options.cardId)
            : undefined;
        if (preferred) {
          await loadCard(result.id, preferred.card_id, note, initialSide);
          return;
        }
        setPreview({
          status: "chooser",
          resultId: result.id,
          note,
          cards: note.cards,
        });
        return;
      }
      await loadCard(result.id, note.cards[0]!.card_id, note, initialSide);
    },
    [client, loadCard],
  );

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

  const snapshotForEdit = useCallback(
    (resultId?: string): QuickFindSnapshot => {
      const activeResult = search.results[activeIndex] ?? null;
      const useCurrent =
        activeResult !== null &&
        (resultId === undefined || activeResult.id === resultId);
      const previewIsCurrent =
        preview.status === "card" &&
        activeResult !== null &&
        preview.resultId === activeResult.id;
      return {
        keyword,
        meaning,
        matchCase,
        selectedCardIds: [...selectedCardIds],
        activeResultId: useCurrent
          ? activeResult.id
          : resultId ?? activeResult?.id ?? null,
        side: useCurrent && previewIsCurrent ? side : "front",
        previewCardId:
          useCurrent && previewIsCurrent ? preview.cardId : null,
      };
    },
    [
      activeIndex,
      keyword,
      matchCase,
      meaning,
      preview,
      search.results,
      selectedCardIds,
      side,
    ],
  );

  /** Open the note editor and remember Quick Find for the return trip. */
  const editCard = useCallback(
    (noteId: string, resultId?: string) => {
      if (onEditRequest) {
        onEditRequest({ noteId, snapshot: snapshotForEdit(resultId) });
        return;
      }
      onClose({ keepFocus: true });
      events.emit("note.editRequested", { noteId });
    },
    [events, onClose, onEditRequest, snapshotForEdit],
  );

  const openCardPreview = useCallback(
    async (cardId: string, noteId: string) => {
      const token = ++cardPreviewTokenRef.current;
      if (preview.status === "card" && preview.cardId === cardId) {
        setCardPreview({
          status: "ready",
          cardId,
          content: preview.content,
          note: preview.note,
        });
        return;
      }
      setCardPreview({ status: "loading", cardId });
      try {
        const [content, note] = await Promise.all([
          client.getReviewCardContent(cardId),
          client.getNote(noteId).catch(() => null),
        ]);
        if (token !== cardPreviewTokenRef.current) {
          return;
        }
        setCardPreview({ status: "ready", cardId, content, note });
      } catch (caught) {
        if (token !== cardPreviewTokenRef.current) {
          return;
        }
        setCardPreview({
          status: "error",
          cardId,
          message:
            caught instanceof Error
              ? caught.message
              : "Could not load this card.",
        });
      }
    },
    [client, preview],
  );

  const closeCardPreview = useCallback(() => {
    cardPreviewTokenRef.current += 1;
    setCardPreview(null);
  }, []);

  const deleteCard = useCallback(
    async (cardId: string, noteId: string, result: QuickResult) => {
      const confirmed = ownerWindowOf(container).confirm(
        "Delete this card? If it is the note's last card, the note is also deleted.",
      );
      if (!confirmed) {
        return;
      }
      setActionError(null);
      try {
        await client.deleteCard(cardId);
      } catch (caught) {
        setActionError(
          caught instanceof Error
            ? caught.message
            : "Could not delete the card.",
        );
        return;
      }
      let noteStillExists = true;
      try {
        await client.getNote(noteId);
      } catch {
        noteStillExists = false;
        events.emit("note.deleted", { noteId });
      }
      setSelectedCardIds((current) =>
        current.filter((id) => id !== cardId),
      );
      if (preview.status === "card" && preview.cardId === cardId) {
        if (result.kind === "note" && noteStillExists) {
          void openResult(result);
        } else {
          resultIdRef.current += 1;
          setPreview({ status: "idle" });
        }
      }
      if (cardPreview !== null && cardPreview.cardId === cardId) {
        closeCardPreview();
      }
      setSelectionNotice("Card deleted.");
      events.emit("cards.changed", {});
      setSearchRefreshToken((current) => current + 1);
    },
    [
      cardPreview,
      client,
      closeCardPreview,
      container,
      events,
      openResult,
      preview,
    ],
  );

  const handleResultDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>, result: QuickResult) => {
      if (result.kind !== "card") {
        return;
      }
      if ((event.target as HTMLElement).closest("input, button") !== null) {
        return;
      }
      event.preventDefault();
      editCard(result.noteId, result.id);
    },
    [editCard],
  );

  // The first result is a useful preview without requiring a click. A session
  // restored after editing reopens the row and face the reviewer left.
  const resultsKey = search.results.map((result) => result.id).join("\n");
  useEffect(() => {
    setSelectionAnchor(null);
    setRowMenu(null);
    if (search.results.length > 0) {
      const pending = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      const restoredIndex = pending?.activeResultId
        ? search.results.findIndex(
            (result) => result.id === pending.activeResultId,
          )
        : -1;
      const index = restoredIndex >= 0 ? restoredIndex : 0;
      setActiveIndex(index);
      void openResult(
        search.results[index]!,
        pending && restoredIndex >= 0
          ? { side: pending.side, cardId: pending.previewCardId }
          : undefined,
      );
    } else {
      setActiveIndex(-1);
      resultIdRef.current += 1;
      setPreview({ status: "idle" });
    }
    // A changed result set reopens its active row; the id key avoids repeating
    // when the same rows are re-rendered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultsKey]);

  const cardResults = useMemo(
    () =>
      search.results.filter(
        (result): result is CardQuickResult => result.kind === "card",
      ),
    [search.results],
  );

  const cardResultIndices = useMemo(() => {
    const indices: number[] = [];
    search.results.forEach((result, index) => {
      if (result.kind === "card") {
        indices.push(index);
      }
    });
    return indices;
  }, [search.results]);

  const previewCardId =
    preview.status === "card" ? preview.cardId : null;

  const cardLabel = useCallback(
    (cardId: string): string => {
      const cardResult = search.results.find(
        (result) => result.kind === "card" && result.cardId === cardId,
      );
      if (cardResult) {
        return cardResult.primary;
      }
      if (preview.status === "card" && preview.cardId === cardId) {
        const source = search.results.find(
          (result) => result.id === preview.resultId,
        );
        if (source) {
          return source.primary;
        }
      }
      return cardId;
    },
    [preview, search.results],
  );

  const toggleSelection = useCallback(
    (cardId: string, index: number | null) => {
      if (selectedCardIds.includes(cardId)) {
        setSelectedCardIds(selectedCardIds.filter((id) => id !== cardId));
        setSelectionNotice(null);
      } else {
        const next = appendSelection(selectedCardIds, [cardId]);
        setSelectedCardIds(next.ids);
        setSelectionNotice(next.trimmed > 0 ? selectionCapNotice : null);
      }
      setSelectionAnchor(index);
    },
    [selectedCardIds],
  );

  const addToSelection = useCallback(
    (cardId: string) => {
      if (selectedCardIds.includes(cardId)) {
        return;
      }
      const next = appendSelection(selectedCardIds, [cardId]);
      setSelectedCardIds(next.ids);
      setSelectionNotice(next.trimmed > 0 ? selectionCapNotice : null);
      setSelectionAnchor(null);
    },
    [selectedCardIds],
  );

  const selectAllCardResults = useCallback(() => {
    const next = appendSelection(
      selectedCardIds,
      cardResults.map((result) => result.cardId),
    );
    setSelectedCardIds(next.ids);
    setSelectionNotice(next.trimmed > 0 ? selectionCapNotice : null);
    setSelectionAnchor(null);
  }, [cardResults, selectedCardIds]);

  const clearSelection = useCallback(() => {
    setSelectedCardIds([]);
    setSelectionAnchor(null);
    setSelectionNotice(null);
  }, []);

  const extendSelection = useCallback(
    (index: number) => {
      const clicked = search.results[index];
      if (clicked?.kind !== "card") {
        return;
      }
      if (selectionAnchor === null) {
        toggleSelection(clicked.cardId, index);
        return;
      }
      const from = cardResultIndices.indexOf(
        Math.min(selectionAnchor, index),
      );
      const to = cardResultIndices.indexOf(Math.max(selectionAnchor, index));
      if (from < 0 || to < 0) {
        toggleSelection(clicked.cardId, index);
        return;
      }
      const ids = cardResultIndices
        .slice(from, to + 1)
        .flatMap((resultIndex) => {
          const result = search.results[resultIndex];
          return result?.kind === "card" ? [result.cardId] : [];
        });
      const next = appendSelection(selectedCardIds, ids);
      setSelectedCardIds(next.ids);
      setSelectionNotice(next.trimmed > 0 ? selectionCapNotice : null);
      setSelectionAnchor(index);
    },
    [
      cardResultIndices,
      search.results,
      selectedCardIds,
      selectionAnchor,
      toggleSelection,
    ],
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

  const handleResultClick = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      index: number,
      result: QuickResult,
    ) => {
      if (result.kind !== "card") {
        selectResult(index);
        return;
      }
      if (event.shiftKey) {
        extendSelection(index);
        selectResult(index);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        toggleSelection(result.cardId, index);
        selectResult(index);
        return;
      }
      selectResult(index);
    },
    [extendSelection, selectResult, toggleSelection],
  );

  const handleResultContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      index: number,
      result: QuickResult,
    ) => {
      event.preventDefault();
      setRowMenu({ x: event.clientX, y: event.clientY, index, result });
    },
    [],
  );

  const handleResultKeyDown = useCallback(
    (
      event: ReactKeyboardEvent<HTMLDivElement>,
      index: number,
      result: QuickResult,
    ) => {
      // A checkbox or another control inside the row owns its own keys.
      if (event.target !== event.currentTarget) {
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        selectResult(index);
        return;
      }
      if (event.key === " " || event.key === "Spacebar") {
        if (result.kind !== "card") {
          return;
        }
        event.preventDefault();
        toggleSelection(result.cardId, index);
      }
    },
    [selectResult, toggleSelection],
  );

  const rowsByCard = useMemo(() => {
    const rows: Record<string, BrowserRowOut> = {};
    for (const result of search.results) {
      if (result.kind === "card") {
        rows[result.cardId] = result.row;
      }
    }
    return rows;
  }, [search.results]);

  const runPreflight = useCallback(
    async (request: QuickFindPreflightRequest): Promise<void> => {
      const token = ++preflightTokenRef.current;
      setPreflight({ status: "busy", request });
      try {
        const result = await buildQuickFindPreflight(client, request);
        if (token !== preflightTokenRef.current) {
          return;
        }
        setPreflight({ status: "ready", request, result });
      } catch (caught) {
        if (token !== preflightTokenRef.current) {
          return;
        }
        setPreflight({
          status: "error",
          request,
          message:
            caught instanceof Error
              ? caught.message
              : "Could not check these cards.",
        });
      }
    },
    [client],
  );

  const openPreflight = useCallback(
    (cardIds: readonly string[], mode: GuestBatchMode) => {
      const ids = [...new Set(cardIds.filter((cardId) => cardId !== ""))];
      if (ids.length === 0) {
        return;
      }
      void runPreflight({
        cardIds: ids,
        mode,
        liveCardId:
          targetReviewPanelId === null
            ? null
            : getReviewLiveCard(targetReviewPanelId),
        rows: rowsByCard,
      });
    },
    [rowsByCard, runPreflight, targetReviewPanelId],
  );

  const cancelPreflight = useCallback(() => {
    preflightTokenRef.current += 1;
    setPreflight({ status: "closed" });
  }, []);

  const switchMode = useCallback(
    (mode: GuestMode) => {
      if (preflight.status === "closed") {
        return;
      }
      void runPreflight({ ...preflight.request, mode });
    },
    [preflight, runPreflight],
  );

  const unblockSkipped = useCallback(async () => {
    if (preflight.status !== "ready") {
      return;
    }
    const cardIds = preflight.result.skipped
      .filter(
        (skip) => skip.reason === "suspended" || skip.reason === "buried",
      )
      .map((skip) => skip.cardId);
    if (cardIds.length === 0) {
      return;
    }
    const request = preflight.request;
    const token = ++preflightTokenRef.current;
    setPreflight({ status: "busy", request });
    try {
      await unblockQuickFindCards(client, cardIds);
    } catch (caught) {
      if (token !== preflightTokenRef.current) {
        return;
      }
      setPreflight({
        status: "error",
        request,
        message:
          caught instanceof Error
            ? caught.message
            : "Could not unblock these cards.",
      });
      return;
    }
    if (token !== preflightTokenRef.current) {
      return;
    }
    // Re-query after the writes; the handles now serve the unblocked cards.
    // The search rows still say suspended/buried, so drop them for this run and
    // let the fresh queue/probes decide.
    const rows = request.rows
      ? Object.fromEntries(
          Object.entries(request.rows).filter(
            ([cardId]) => !cardIds.includes(cardId),
          ),
        )
      : null;
    await runPreflight({ ...request, rows });
  }, [client, preflight, runPreflight]);

  const confirmReview = useCallback(() => {
    if (preflight.status !== "ready") {
      return;
    }
    const { mode, eligible } = preflight.result;
    if (mode === null || eligible.length === 0) {
      return;
    }
    const label =
      eligible.length === 1 ? cardLabel(eligible[0]!) : `${eligible.length} cards`;
    startGuestBatch(
      { cardIds: eligible, mode, label },
      targetReviewPanelId,
      (payload) => events.emit("review.guestBatchRequested", payload),
      () => events.emit("review.focusRequested", {}),
    );
    // The handoff is synchronous on purpose: the Review pane takes the Quick
    // Find clock snapshot before the close event restores it. With no target
    // pane the shell focused Review, so closing must not put focus back on an
    // opener behind it; a target pane keeps the normal opener restore.
    onClose({ keepFocus: targetReviewPanelId === null });
  }, [
    cardLabel,
    events,
    onClose,
    preflight,
    targetReviewPanelId,
  ]);

  const reviewIds =
    selectedCardIds.length > 0
      ? selectedCardIds
      : previewCardId
        ? [previewCardId]
        : [];
  const reviewKey = reviewIds.join("\n");

  // A ready preflight is a snapshot of the selection it was run for. Any
  // selection or preview change invalidates it, so Confirm can never hand off
  // a set the reviewer has already changed.
  useEffect(() => {
    preflightTokenRef.current += 1;
    setPreflight((current) =>
      current.status === "closed" ? current : { status: "closed" },
    );
  }, [reviewKey]);

  const skippedGroups = useMemo(() => {
    if (preflight.status !== "ready") {
      return [];
    }
    const groups = new Map<GuestSkipReason, string[]>();
    for (const skip of preflight.result.skipped) {
      const ids = groups.get(skip.reason) ?? [];
      ids.push(skip.cardId);
      groups.set(skip.reason, ids);
    }
    return SKIP_REASON_ORDER.filter((reason) => groups.has(reason)).map(
      (reason) => ({ reason, cardIds: groups.get(reason)! }),
    );
  }, [preflight]);

  const modeOffers = useMemo((): GuestMode[] => {
    if (preflight.status !== "ready" || preflight.result.mode === null) {
      return [];
    }
    const reasons = new Set(
      preflight.result.skipped.map((skip) => skip.reason),
    );
    const offers: GuestMode[] = [];
    if (preflight.result.mode === "standard") {
      // A future REVIEW/LEARNING card that was not reviewed today is labelled
      // "not due"; Forced is the mode that would actually serve it.
      if (reasons.has("over limit") || reasons.has("not due")) {
        offers.push("forced");
      }
      if (reasons.has("reviewed today")) {
        offers.push("cram");
      }
    } else if (
      preflight.result.mode === "forced" &&
      reasons.has("reviewed today")
    ) {
      offers.push("cram");
    }
    return offers;
  }, [preflight]);

  const canUnblock =
    preflight.status === "ready" &&
    preflight.result.skipped.some(
      (skip) => skip.reason === "suspended" || skip.reason === "buried",
    );

  const rowMenuItems = useMemo((): ContextMenuItem[] => {
    if (rowMenu === null) {
      return [];
    }
    const { result, index } = rowMenu;
    const menuCardId =
      result.kind === "card"
        ? result.cardId
        : preview.status === "card" && preview.resultId === result.id
          ? preview.cardId
          : null;
    const isSelected =
      menuCardId !== null && selectedCardIds.includes(menuCardId);
    const items: ContextMenuItem[] = [
      {
        label: "Preview",
        testId: "quick-find-menu-preview",
        onSelect: () => {
          if (result.kind === "card") {
            if (search.results[activeIndex]?.id !== result.id) {
              selectResult(index);
            }
            void openCardPreview(result.cardId, result.noteId);
            return;
          }
          if (preview.status === "card" && preview.resultId === result.id) {
            void openCardPreview(preview.cardId, result.noteId);
            return;
          }
          selectResult(index);
        },
      },
      {
        label: result.kind === "card" ? "Edit card" : "Edit note",
        testId:
          result.kind === "card"
            ? "quick-find-menu-edit-card"
            : "quick-find-menu-edit-note",
        onSelect: () => editCard(result.noteId, result.id),
      },
    ];
    if (menuCardId !== null) {
      items.push(
        {
          label: "Review this card (auto)",
          testId: "quick-find-menu-review-card",
          onSelect: () => openPreflight([menuCardId], "auto"),
        },
        {
          label: isSelected ? "Remove from selection" : "Add to selection",
          testId: "quick-find-menu-toggle-selection",
          onSelect: () => toggleSelection(menuCardId, index),
        },
      );
    }
    // The mode actions target the selection; with no selection they target the
    // row the menu was opened on, never a different previewed card.
    const menuSelection =
      selectedCardIds.length > 0
        ? selectedCardIds
        : menuCardId !== null
          ? [menuCardId]
          : [];
    for (const mode of ["standard", "forced", "cram"] as GuestMode[]) {
      items.push({
        label: `Review selected as ${modeName(mode)}`,
        testId: `quick-find-menu-review-${mode}`,
        disabled: menuSelection.length === 0,
        onSelect: () => openPreflight(menuSelection, mode),
      });
    }
    if (menuCardId !== null) {
      items.push({
        label: "Delete card",
        testId: "quick-find-menu-delete-card",
        danger: true,
        onSelect: () => void deleteCard(menuCardId, result.noteId, result),
      });
    }
    return items;
  }, [
    activeIndex,
    deleteCard,
    editCard,
    openCardPreview,
    openPreflight,
    preview,
    rowMenu,
    search.results,
    selectResult,
    selectedCardIds,
    toggleSelection,
  ]);

  const confirmDisabled =
    preflight.status !== "ready" ||
    preflight.result.mode === null ||
    preflight.result.eligible.length === 0;

  /** The share the rendered 200px results minimum represents at this width. */
  function renderedMinSplit(): number {
    const width = bodyRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0) {
      return MIN_QUICK_FIND_SPLIT;
    }
    return Math.min(
      MAX_QUICK_FIND_SPLIT,
      Math.max(MIN_QUICK_FIND_SPLIT, QUICK_FIND_RESULTS_MIN_WIDTH / width),
    );
  }

  function updateSplit(value: number): number {
    const next = Math.max(
      renderedMinSplit(),
      clampQuickFindSplit(value),
    );
    splitRef.current = next;
    setSplit(next);
    return next;
  }

  function beginSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    const body = bodyRef.current;
    const results = resultsPaneRef.current;
    if (!body || !results) {
      return;
    }
    const bodyWidth = body.getBoundingClientRect().width;
    if (bodyWidth <= 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.active = "true";
    splitDragRef.current = {
      startX: event.clientX,
      startWidth: results.getBoundingClientRect().width,
      bodyWidth,
    };
  }

  function moveSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = splitDragRef.current;
    if (!drag) {
      return;
    }
    updateSplit(
      (drag.startWidth + event.clientX - drag.startX) / drag.bodyWidth,
    );
  }

  function endSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!splitDragRef.current) {
      return;
    }
    splitDragRef.current = null;
    delete event.currentTarget.dataset.active;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    saveQuickFindSplit(splitRef.current);
  }

  function keySplitResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = splitRef.current - step;
    } else if (event.key === "ArrowRight") {
      next = splitRef.current + step;
    } else if (event.key === "Home") {
      next = MIN_QUICK_FIND_SPLIT;
    } else if (event.key === "End") {
      next = MAX_QUICK_FIND_SPLIT;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    updateSplit(next);
    saveQuickFindSplit(splitRef.current);
  }

  function resetSplit() {
    updateSplit(DEFAULT_QUICK_FIND_SPLIT);
    saveQuickFindSplit(DEFAULT_QUICK_FIND_SPLIT);
  }

  return (
    <FloatingWindow
      title="Quick Find"
      ariaLabel="Quick Find"
      closeLabel="Close Quick Find"
      resizeLabel="Resize Quick Find"
      onClose={onClose}
      container={container}
      // The row menu owns Escape while it is open; otherwise this listener
      // would close the whole window before the menu sees the key.
      closeOnEscape={rowMenu === null}
      modal
      // Match the floating Preview window's initial width: 80% of the
      // owning app window instead of a fixed wider/narrower pixel size.
      preferredWidthFraction={0.8}
      preferredHeight={640}
      minWidth={560}
      minHeight={380}
      testId="quick-find-window"
      rememberSize={quickFindWindowSizePreference}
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
            helpHint="Search and select cards to review without leaving Review."
            testId="quick-find-search"
          />
        </div>
        <div
          ref={bodyRef}
          className={styles.body}
          style={
            {
              "--results-share": split,
              "--results-min": `${QUICK_FIND_RESULTS_MIN_WIDTH}px`,
            } as CSSProperties
          }
        >
          <div ref={resultsPaneRef} className={styles.resultsPane}>
            <div className={styles.selectionBar}>
              <button
                className={styles.secondary}
                type="button"
                data-testid="quick-find-select-all"
                disabled={cardResults.length === 0}
                onClick={selectAllCardResults}
              >
                Select all card results
              </button>
              <button
                className={styles.secondary}
                type="button"
                data-testid="quick-find-clear-selection"
                disabled={selectedCardIds.length === 0}
                onClick={clearSelection}
              >
                Clear selection
              </button>
            </div>
            {search.status === "error" ? (
              <p className={styles.error} role="alert">
                {search.error}
              </p>
            ) : null}
            {actionError ? (
              <p className={styles.error} role="alert">
                {actionError}
              </p>
            ) : null}
            {search.status === "idle" ? (
              <p className={styles.hint}>
                Type to find a card. Preview it, then select cards to review.
              </p>
            ) : null}
            <ul
              className={styles.results}
              role="listbox"
              aria-label="Quick Find results"
              aria-multiselectable="true"
              data-testid="quick-find-results"
            >
              {search.results.map((result, index) => {
                const checked =
                  result.kind === "card" &&
                  selectedCardIds.includes(result.cardId);
                return (
                  <li key={result.id}>
                    <div
                      role="option"
                      aria-selected={checked}
                      data-active={index === activeIndex ? "true" : undefined}
                      tabIndex={index === activeIndex ? 0 : -1}
                      className={[
                        styles.result,
                        index === activeIndex ? styles.resultActive : "",
                        checked ? styles.resultSelected : "",
                        rowMenu?.index === index ? styles.resultMenuOpen : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-testid="quick-find-result"
                      onClick={(event) =>
                        handleResultClick(event, index, result)
                      }
                      onDoubleClick={(event) =>
                        handleResultDoubleClick(event, result)
                      }
                      onContextMenu={(event) =>
                        handleResultContextMenu(event, index, result)
                      }
                      onKeyDown={(event) =>
                        handleResultKeyDown(event, index, result)
                      }
                      onFocus={() => setActiveIndex(index)}
                    >
                      {result.kind === "card" ? (
                        <input
                          type="checkbox"
                          className={styles.selectBox}
                          data-testid="quick-find-select"
                          aria-label={`Select ${result.primary}`}
                          checked={checked}
                          tabIndex={-1}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() =>
                            toggleSelection(result.cardId, index)
                          }
                        />
                      ) : (
                        <span className={styles.selectSpacer} aria-hidden="true" />
                      )}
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
                    </div>
                  </li>
                );
              })}
            </ul>
            {search.matched !== null &&
            search.results.length < search.matched ? (
              <p className={styles.hint}>
                Showing {search.results.length} of {search.matched}.
              </p>
            ) : null}
          </div>
          <div
            className={styles.splitter}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Quick Find results and preview"
            aria-valuemin={Math.round(MIN_QUICK_FIND_SPLIT * 100)}
            aria-valuemax={Math.round(MAX_QUICK_FIND_SPLIT * 100)}
            aria-valuenow={Math.round(split * 100)}
            tabIndex={0}
            title="Drag to resize the results and preview; use Left/Right arrows; double-click to reset"
            data-testid="quick-find-split"
            onPointerDown={beginSplitResize}
            onPointerMove={moveSplitResize}
            onPointerUp={endSplitResize}
            onPointerCancel={endSplitResize}
            onKeyDown={keySplitResize}
            onDoubleClick={resetSplit}
          />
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
                      onClick={() => {
                        addToSelection(card.card_id);
                        void loadCard(
                          preview.resultId,
                          card.card_id,
                          preview.note,
                        );
                      }}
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
                </div>
                <div className={styles.cardHost}>
                  <QuickFindCard
                    content={preview.content}
                    note={preview.note}
                    side={side}
                  />
                </div>
              </>
            ) : null}
            {preflight.status !== "closed" ? (
              <section
                className={styles.preflight}
                data-testid="quick-find-preflight"
                aria-label="Review preflight"
              >
                <div className={styles.preflightHeader}>
                  <strong>Review preflight</strong>
                  {preflight.status === "ready" ? (
                    <span
                      className={styles.preflightMode}
                      data-testid="quick-find-preflight-mode"
                    >
                      {preflightModeLabel(preflight.result)}
                    </span>
                  ) : null}
                </div>
                {preflight.status === "busy" ? (
                  <p
                    className={styles.hint}
                    data-testid="quick-find-preflight-busy"
                  >
                    Checking cards…
                  </p>
                ) : null}
                {preflight.status === "error" ? (
                  <p
                    className={styles.error}
                    role="alert"
                    data-testid="quick-find-preflight-error"
                  >
                    {preflight.message}
                  </p>
                ) : null}
                {preflight.status === "ready" ? (
                  <>
                    <p
                      className={styles.preflightEligible}
                      data-testid="quick-find-preflight-eligible"
                    >
                      {preflight.result.eligible.length} eligible
                    </p>
                    {preflight.result.trimmed > 0 ? (
                      <p className={styles.notice}>
                        Only the first {QUICK_FIND_SELECTION_CAP} selected
                        cards were checked.
                      </p>
                    ) : null}
                    {skippedGroups.length > 0 ? (
                      <div
                        className={styles.skipped}
                        data-testid="quick-find-preflight-skipped"
                      >
                        <p className={styles.hint}>Skipped</p>
                        <ul className={styles.reasonList}>
                          {skippedGroups.map((group) => (
                            <li className={styles.reasonRow} key={group.reason}>
                              <span
                                className={styles.reasonName}
                                data-testid="quick-find-skip-reason"
                                data-reason={group.reason}
                              >
                                {group.reason}
                              </span>
                              <span className={styles.reasonCards}>
                                {group.cardIds
                                  .map((cardId) => cardLabel(cardId))
                                  .join(", ")}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div className={styles.preflightActions}>
                      <button
                        className={styles.primary}
                        type="button"
                        data-testid="quick-find-review-eligible"
                        disabled={confirmDisabled}
                        onClick={confirmReview}
                      >
                        Review eligible only
                      </button>
                      {modeOffers.map((mode) => (
                        <button
                          key={mode}
                          className={styles.secondary}
                          type="button"
                          data-testid="quick-find-use-mode"
                          data-mode={mode}
                          onClick={() => switchMode(mode)}
                        >
                          Review as {modeName(mode)}
                        </button>
                      ))}
                      {canUnblock ? (
                        <button
                          className={styles.secondary}
                          type="button"
                          data-testid="quick-find-unblock"
                          onClick={() => void unblockSkipped()}
                        >
                          Unbury &amp; unsuspend
                        </button>
                      ) : null}
                      <button
                        className={styles.secondary}
                        type="button"
                        data-testid="quick-find-cancel-preflight"
                        onClick={cancelPreflight}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <div className={styles.preflightActions}>
                    <button
                      className={styles.secondary}
                      type="button"
                      data-testid="quick-find-cancel-preflight"
                      onClick={cancelPreflight}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </div>
        <div className={styles.footer}>
          <span
            className={styles.selectionCount}
            data-testid="quick-find-selection-count"
          >
            {selectedCardIds.length} selected
          </span>
          <button
            className={styles.primary}
            type="button"
            data-testid="quick-find-review"
            disabled={reviewIds.length === 0}
            onClick={() =>
              openPreflight(
                reviewIds,
                reviewIds.length === 1 ? "auto" : "standard",
              )
            }
          >
            Review
          </button>
        </div>
        {selectionNotice ? (
          <p className={styles.notice} role="status">
            {selectionNotice}
          </p>
        ) : null}
      </div>
      {rowMenu !== null ? (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          label="Quick Find result actions"
          items={rowMenuItems}
          onClose={() => setRowMenu(null)}
          container={container}
          testId="quick-find-row-menu"
          layerZIndex={ROW_MENU_Z_INDEX}
        />
      ) : null}
      {cardPreview !== null ? (
        <CardPreviewWindow
          key={cardPreview.cardId}
          state={cardPreview}
          container={container}
          onClose={closeCardPreview}
        />
      ) : null}
    </FloatingWindow>
  );
});
