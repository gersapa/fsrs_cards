import type {
  BrowserCounts,
  BrowserPageOut,
  BrowserRowOut,
  BrowserSort,
  CardBulkFlagOut,
  DeckOut,
  NoteBulkDeckOut,
  NoteBulkTagsOut,
  NoteTypeOut,
  RetrievalHitOut,
  RetrievalStatusOut,
  TagOut,
} from "@fsrs-cards/api-client";
import { FsrsCardsApiError } from "@fsrs-cards/api-client";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { MAX_CONTEXT_NOTES } from "../../shell/assistantContext";
import { DeckPathBreadcrumb } from "../../shell/DeckPathBreadcrumb";
import { deckPathLabel } from "../../shell/deckPath";
import {
  getMatchCase,
  setMatchCase,
  subscribeMatchCase,
} from "../../shell/matchCase";
import { FunnelIcon, LiveIcon } from "../../shell/searchIcons";
import {
  getSchedulingTools,
  subscribeSchedulingTools,
  type SchedulingToolsPreferences,
} from "../../shell/schedulingToolsPreferences";
import {
  getSearchPrefs,
  subscribeSearchPrefs,
  type SearchPrefs,
} from "../../shell/searchPreferences";
import {
  takePendingBrowseNotesIntent,
  type BrowseNotesIntent,
} from "../../shell/browseNotesIntent";
import { takePendingSemanticIndexIntent } from "../../shell/semanticIndexIntent";
import { useSemanticIndex } from "../../shell/SemanticIndexProvider";
import {
  takePendingBrowseSearchIntent,
  type BrowseSearchIntent,
} from "../../shell/browseSearchIntent";
import { ConfirmDialog } from "../../shell/ConfirmDialog";
import { ExportMenu, type ExportFormat } from "../../shell/ExportMenu";
import { RescheduleDialog } from "../../shell/reschedule/RescheduleDialog";
import { useFocusTrap } from "../../shell/useFocusTrap";
import { SearchFields } from "../../shell/SearchFields";
import type {
  RescheduleCard,
  RescheduleChange,
} from "../../shell/reschedule/rescheduleMath";
import { usePlatform, useServices } from "../../shell/PanelServicesContext";
import { helpUrl } from "../../shell/help";
import {
  claimHoverPreviewOwner,
  createHoverPreviewOwner,
  releaseHoverPreviewOwner,
  subscribeHoverPreviewOwner,
} from "../../shell/hoverPreviewOwner";
import { ownerWindowOf } from "../../shell/portalTarget";
import { resolveReviewHistoryOpenShortcut } from "../../shell/reviewHistory";
import { getReviewCardDeck } from "../../shell/reviewCardScope";
import { getReviewScope } from "../../shell/reviewScope";
import { setBrowseSelection } from "../../shell/browseSelection";
import {
  loadDragConfirmSettings,
  shouldConfirmDrag,
  type DragConfirmKind,
} from "../../shell/dragConfirm";
import { buildTagTree, type TagTreeNode } from "../../shell/tagTree";
import { TODAY_SEARCHES } from "../../shell/todaySearches";
import type { PanelProps } from "../../shell/types";
import {
  BROWSE_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  FLAG_LABELS,
  cellText,
  combineFilters,
  deckSearch,
  dueCellTitle,
  fieldColumnId,
  fieldNameOf,
  flagColor,
  formatDueDisplay,
  isFieldColumnId,
  isIdentifierColumn,
  noteTypeSearch,
  importanceCell,
  importanceTitle,
  rowAccent,
  rsdCellTitle,
  stateLabel,
  tagSearch,
  visibleColumns,
  type BrowseColumn,
  type BrowseColumnId,
  type BrowseColumnKey,
} from "./browseUtils";
import { BrowseCardInfoDialog } from "./BrowseCardInfoDialog";
import { FindDuplicatesDialog } from "./FindDuplicatesDialog";
import {
  BrowseColumnMenu,
  type AvailableField,
} from "./BrowseColumnMenu";
import { BrowseMenuBar } from "./BrowseMenuBar";
import { BrowseNoteTypeDialog, BrowseTagsDialog } from "./BrowseMenuDialogs";
import { DeckPickerDialog } from "../../shell/DeckPickerDialog";
import { selectionDeckState } from "../../shell/deckPickerModel";
import { NewDeckDialog } from "../../shell/NewDeckDialog";
import { SemanticIndexDialog } from "./SemanticIndexDialog";
import { BrowseFilterStrip } from "./BrowseFilterStrip";
import { BrowseFilterManagerDialog } from "./BrowseFilterManagerDialog";
import {
  buildFilterFragment,
  composeFilterFragment,
  countFilterRows,
  defaultFilterRows,
  describeFilterRows,
  findFilterFragment,
  loadFilterRows,
  removeFilterFragment,
  resolveDefaultDeckPath,
  rowsWithRsd,
  rsdFromRows,
  saveFilterRows,
  validateFilterRows,
  type FilterFragmentMatch,
  type FilterRow,
} from "./elementFilter";
import {
  adHocCardScope,
  adHocQueryScope,
  adHocReviewRequest,
  startAdHocReview,
  type AdHocReviewMode,
} from "../../shell/adHocReview";
import {
  ContextMenu,
  type ContextMenuCloseReason,
} from "../../shell/ContextMenu";
import { loadFilterRowLimit } from "../../shell/filterRowLimit";
import { reviewContextMenuItem } from "../../shell/reviewMenu";
import {
  defaultRsdDate,
  describeRsd,
  rsdToClient,
  rsdToScope,
  type RsdCondition,
} from "../../shell/rsd";
import { BrowseRowPreview } from "./BrowseRowPreview";
import {
  deckReviewTarget,
  flagReviewTarget,
  noteTypeReviewTarget,
  savedSearchReviewTarget,
  stateReviewTarget,
  tagReviewTarget,
  todayReviewTarget,
  untaggedReviewTarget,
  type TreeReviewTarget,
} from "./treeReviewTargets";
import { buildDeckTree, type DeckTreeNode } from "./browseDeckTree";
import {
  SemanticMatchCell,
  countSuffix,
  dueCellClass,
  semanticRankMap,
} from "./SemanticMatchCell";
import type { PreviewPoint } from "../../shell/previewPosition";
import {
  loadDueDisplay,
  saveDueDisplay,
  type DueDisplay,
} from "./dueDisplay";
import {
  loadImportanceDisplay,
  saveImportanceDisplay,
  type ImportanceDisplay,
  type ImportanceTier,
} from "./importanceDisplay";
import { BrowseShortcutsDialog } from "./BrowseShortcutsDialog";
import {
  CELL_PADDING_X,
  clampColumnWidth,
  columnMinWidth,
  columnWidth,
  DEFAULT_COLUMN_WIDTHS,
  fillSortFieldWidth,
  loadColumnWidths,
  resetColumnWidth,
  saveColumnWidths,
  type BrowseWidthKey,
} from "./columnWidths";
import {
  loadPinnedColumn,
  savePinnedColumn,
  visiblePinnedCells,
  type BrowseCellKey,
} from "./pinnedColumn";
import {
  type BrowseMenuActionId,
  type BrowseMenuContext,
} from "./browseMenuModel";
import { resolveBrowseShortcut } from "./browseShortcuts";
import { loadFiltersVisible, saveFiltersVisible } from "./browseViewPrefs";
import {
  buildKnownValues,
  deckFacetValue,
  emptySelection,
  flagFacetValue,
  includeTargets,
  isSidebarFacet,
  noteTypeFacetValue,
  parseSidebarSelection,
  rangeInFacet,
  selectionState,
  serializeSidebarSelection,
  setFacetRange,
  stateFacetValue,
  tagFacetValue,
  todayFacetValue,
  toggleSelection,
  untaggedFacetValue,
  type FacetValue,
  type FilterTarget,
  type RenderedFilterRow,
  type SidebarFacet,
  type SidebarSelection,
} from "./sidebarSelection";
import { BrowserEditCard } from "./BrowserEditCard";
import { BrowseRowMenu, type RowMenuCloseReason } from "./BrowseRowMenu";
import {
  navigationTarget,
  pageStep,
  rangeIds,
  toggleId,
  type NavigationMode,
} from "./browseNavigation";
import { DEFAULT_ROW_HEIGHT, rovingIndexForWindow } from "./rowWindow";
import { useRowWindow } from "./useRowWindow";
import {
  commonFlag,
  type RowMenuActionId,
  type RowMenuContext,
  type RowMenuView,
} from "./rowMenuModel";
import {
  chunkBulk,
  dragPayloadForRow,
  isCardDrag,
  planDeckDrop,
  planFlagDrop,
  planTagDrop,
  readCardDrag,
  writeCardDrag,
  type CardDragPayload,
} from "./cardDrag";
import {
  EMPTY_DRAG_HISTORY,
  commitRedo,
  commitUndo,
  deckActionFrom,
  discardRedo,
  discardUndo,
  flagActionFrom,
  forwardRequests,
  inverseRequests,
  peekRedo,
  peekUndo,
  recordDragAction,
  tagActionFrom,
  type DragAction,
  type DragHistory,
} from "./dragHistory";
import { EditorWindow } from "./EditorWindow";
import {
  MAX_EDITOR_SIZE,
  MIN_EDITOR_SIZE,
  clampEditorSize,
  loadEditorPane,
  saveEditorPane,
  type EditorPanePrefs,
} from "./editorPane";
import {
  MAX_FILTER_WIDTH,
  MIN_FILTER_WIDTH,
  MIN_TABLE_WIDTH,
  clampFilterWidth,
  loadFilterWidth,
  saveFilterWidth,
} from "./filterPane";
import {
  LIVE_SEARCH_DELAY_MS,
  loadLiveSearch,
  saveLiveSearch,
} from "./liveSearch";
import {
  EMPTY_PINNED_SEARCH,
  getPinnedSearch,
  pinnedSearchActive,
  savePinnedSearch,
  subscribePinnedSearch,
  type PinnedSearch,
} from "./pinnedFilter";
import {
  DEFAULT_SEARCH_SPLIT,
  MAX_SEARCH_SPLIT,
  MIN_SEARCH_SPLIT,
  clampSearchSplit,
  loadSearchSplit,
  saveSearchSplit,
} from "./searchSplit";
import {
  addSavedSearch,
  loadSavedSearches,
  loadVisibleColumns,
  removeSavedSearch,
  renameSavedSearch,
  saveSavedSearches,
  saveVisibleColumns,
  type SavedSearch,
} from "./savedSearches";
import {
  loadSectionOrder,
  moveSection,
  saveSectionOrder,
  shiftSection,
  type SidebarSectionId,
} from "./sidebarSections";
import {
  browseSectionEntries,
  collapseAllBrowseSections,
  expandAllBrowseSections,
  loadBrowseSectionStack,
  saveBrowseSectionStack,
  toggleBrowseSection,
  type BrowseSectionId,
  type BrowseSectionStackState,
} from "./browseSectionStack";
import styles from "./BrowsePanel.module.css";

const DEFAULT_BROWSE_IMPORTANCE_LABELS = [
  { tier: "a" as const, label: "Vital", value: 9 },
  { tier: "b" as const, label: "High-Yield", value: 5 },
  { tier: "c" as const, label: "Testable", value: 2 },
];
const DEFAULT_BROWSE_RETENTION_OPTIONS = [0.8, 0.85, 0.9, 0.95, 0.97];

/** Keyboard browsing previews rows without remounting the editor per key. */
const EDITOR_PREVIEW_DELAY_MS = 250;

/** Coalesce column-width rescans while scrolling the virtualized table. */
const CONTENT_SCAN_DELAY_MS = 100;

/**
 * The page size used while resolving a whole-match selection. The API accepts
 * up to 1,000 rows per request; 200 keeps each response small.
 */
const MATCH_FETCH_PAGE = 200;

/**
 * The most rows "Select all matching" will fetch across pages. This keeps the
 * cross-page selection bounded while covering ordinary filtered sets; larger
 * sets stay available to Transfer's unbounded Search scope.
 */
const MATCH_SELECTION_MAX = 5000;

/** A drop waiting in the confirmation dialog. */
interface PendingDrop {
  kind: DragConfirmKind;
  cardCount: number;
  title: string;
  message: string;
  hint?: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

/**
 * The drag/drop confirmation is a message box: while it is open, the arrow
 * keys select an action and Enter presses it, like a native dialog.
 */
function DragConfirmDialog({
  pendingDrop,
  busy,
  onCancel,
  onConfirm,
}: {
  pendingDrop: PendingDrop;
  busy: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, busy ? undefined : onCancel, {
    arrowNavigation: true,
  });
  return (
    <div
      className={styles.modalBackdrop}
      data-testid="browse-drag-confirm"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="browse-drag-confirm-title"
      >
        <div className={styles.modalHeader}>
          <h2 id="browse-drag-confirm-title" className={styles.modalTitle}>
            {pendingDrop.title}
          </h2>
        </div>
        <p className={styles.modalHint}>{pendingDrop.message}</p>
        {pendingDrop.hint ? (
          <p className={styles.modalHint}>{pendingDrop.hint}</p>
        ) : null}
        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.textButton}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.searchButton}
            onClick={onConfirm}
          >
            {pendingDrop.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const CARD_STATES: Array<{
  label: string;
  query: string;
  countKey: string;
  dot?: string;
}> = [
  { label: "New", query: "is:new", countKey: "new", dot: "var(--state-new)" },
  { label: "Learning", query: "is:learn", countKey: "learn", dot: "var(--state-learning)" },
  { label: "Review", query: "is:review", countKey: "review", dot: "var(--state-review)" },
  {
    label: "Suspended",
    query: "is:suspended",
    countKey: "suspended",
    dot: "var(--text-muted)",
  },
  {
    label: "Buried",
    query: "is:buried",
    countKey: "buried",
    dot: "var(--border-strong)",
  },
];

const FLAG_SEARCHES: Array<{ label: string; query: string }> = [
  { label: "No flag", query: "flag:0" },
  { label: "Red", query: "flag:1" },
  { label: "Orange", query: "flag:2" },
  { label: "Green", query: "flag:3" },
  { label: "Blue", query: "flag:4" },
  { label: "Yellow", query: "flag:5" },
  { label: "White", query: "flag:6" },
];

/** Titles for the reorderable sidebar sections; Saved Searches and Today are pinned. */
const SECTION_META: Record<SidebarSectionId, { title: string }> = {
  flags: { title: "Flags" },
  state: { title: "Card State" },
  decks: { title: "Decks" },
  noteTypes: { title: "Note Types" },
  tags: { title: "Tags" },
};

function browseSectionTitle(id: BrowseSectionId): string {
  if (id === "saved") {
    return "Saved Searches";
  }
  if (id === "today") {
    return "Today";
  }
  return SECTION_META[id].title;
}

/** Notes with no tags; the negative wildcard is supported by both search backends. */
const UNTAGGED_QUERY = "-tag:*";

/**
 * Run independent mutations with bounded concurrency instead of one request at
 * a time. Stops starting new work after the first failure; in-flight requests
 * finish, and the first error is rethrown (the previous loop had the same
 * partial-application behaviour on failure).
 */
const MUTATION_CONCURRENCY = 6;

const DRAG_HISTORY_SCOPE = "drag changes to flags, decks, and tags";

/** Toolbar hover text: the next action plus what the history actually covers. */
function undoTitle(action: DragAction | null): string {
  return action === null
    ? "Nothing to undo. Drag changes to flags, decks, and tags can be undone."
    : `Undo: ${action.label} (Ctrl+Z). Undoes ${DRAG_HISTORY_SCOPE}.`;
}

function redoTitle(action: DragAction | null): string {
  return action === null
    ? "Nothing to redo. Drag changes to flags, decks, and tags can be redone."
    : `Redo: ${action.label} (Ctrl+Shift+Z). Re-applies ${DRAG_HISTORY_SCOPE}.`;
}

async function runBounded<T>(
  items: readonly T[],
  run: (item: T) => Promise<unknown>,
): Promise<void> {
  let next = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (failure === null) {
      const index = next;
      next += 1;
      if (index >= items.length) {
        return;
      }
      try {
        await run(items[index]!);
      } catch (caught) {
        failure = caught;
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(MUTATION_CONCURRENCY, items.length) },
      () => worker(),
    ),
  );
  if (failure !== null) {
    throw failure;
  }
}

export function BrowsePanel({ instance, active = true }: PanelProps) {
  const { client, events } = useServices();
  const platform = usePlatform();
  const semanticIndex = useSemanticIndex();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [counts, setCounts] = useState<BrowserCounts | null>(null);
  const [keywordQuery, setKeywordQuery] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const [meaningQuery, setMeaningQuery] = useState("");
  const [meaningInput, setMeaningInput] = useState("");
  const [searchSplit, setSearchSplit] = useState(() => loadSearchSplit());
  const [liveSearch, setLiveSearch] = useState(() => loadLiveSearch());
  const [searchPrefs, setSearchPrefs] = useState<SearchPrefs>(() =>
    getSearchPrefs(),
  );
  const [pinnedSearch, setPinnedSearch] = useState<PinnedSearch>(() =>
    getPinnedSearch(),
  );
  /**
   * A fixed set of note IDs from an import result. It replaces the working
   * search until the user edits a field or clears it.
   */
  const [noteIdScope, setNoteIdScope] = useState<{
    ids: string[];
    total: number;
  } | null>(null);
  const [semanticMatches, setSemanticMatches] = useState<
    Map<string, { rank: number; score: number }>
  >(new Map());
  const [semanticMatched, setSemanticMatched] = useState<number | null>(null);
  const [matchCase, setMatchCaseState] = useState(() => getMatchCase());
  const [retrieval, setRetrieval] = useState<RetrievalStatusOut | null>(null);
  const indexing = semanticIndex.state.phase === "running";
  const [sort, setSort] = useState<BrowserSort>("none");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  /** The non-RSD sort to restore when the RSD date is cleared. */
  const previousSortRef = useRef<{
    sort: BrowserSort;
    direction: "asc" | "desc";
  }>({ sort: "none", direction: "asc" });
  const rsdSortActive = sort === "ascending_rsd" || sort === "descending_rsd";
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<BrowserPageOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageAction, setMessageAction] = useState<"undo" | "redo" | null>(
    null,
  );
  const [history, setHistory] = useState<DragHistory>(EMPTY_DRAG_HISTORY);
  const historyRef = useRef(history);
  historyRef.current = history;
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  /**
   * Every row matching the current search, when the user chooses
   * "Select all matching". The table still shows one page; actions use these
   * rows so flags, suspension, and menu state stay correct for hidden cards.
   */
  const [matchSelection, setMatchSelection] = useState<{
    rows: BrowserRowOut[];
    total: number;
  } | null>(null);
  const matchRequestRef = useRef(0);
  const matchAbortRef = useRef<AbortController | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string[] | null>(null);
  const anchorRef = useRef<string | null>(null);
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  /** Row to focus once the window has revealed and mounted it. */
  const pendingFocusRef = useRef<string | null>(null);
  const editorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rowMenu, setRowMenu] = useState<{
    x: number;
    y: number;
    cardId: string;
  } | null>(null);
  const [treeReviewMenu, setTreeReviewMenu] = useState<{
    x: number;
    y: number;
    target: TreeReviewTarget;
  } | null>(null);
  const treeReviewTriggerRef = useRef<HTMLElement | null>(null);
  const [rescheduleCards, setRescheduleCards] = useState<
    RescheduleCard[] | null
  >(null);
  const [schedulingTools, setSchedulingTools] =
    useState<SchedulingToolsPreferences>(getSchedulingTools);
  const [cardInfo, setCardInfo] = useState<BrowserRowOut | null>(null);
  const [noteTypeDialog, setNoteTypeDialog] = useState<{
    rows: BrowserRowOut[];
    noteTypes: NoteTypeOut[];
  } | null>(null);
  const [noteTypeError, setNoteTypeError] = useState<string | null>(null);
  /** Bumped after a type change so the embedded editor reloads the saved note. */
  const [editorReloadToken, setEditorReloadToken] = useState(0);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestGenerationRef = useRef(0);
  /** Note ids and hits for the committed semantic query, reused across sort/page changes. */
  const semanticCacheRef = useRef<{
    meaning: string;
    grammar: string;
    refreshToken: number;
    limit: number;
    minScore: number;
    noteIds: string[];
    hits: RetrievalHitOut[];
    matched: number;
  } | null>(null);
  const pinnedSearchRef = useRef<PinnedSearch>(EMPTY_PINNED_SEARCH);
  const retrievalRef = useRef<RetrievalStatusOut | null>(null);
  const keywordSortRef = useRef<{
    sort: BrowserSort;
    direction: "asc" | "desc";
  }>({ sort: "none", direction: "asc" });
  const meaningInputRef = useRef<HTMLInputElement | null>(null);
  const searchFieldsRef = useRef<HTMLDivElement | null>(null);
  const searchSplitRef = useRef(searchSplit);
  searchSplitRef.current = searchSplit;
  const searchSplitDragRef = useRef<{
    startX: number;
    startShare: number;
    width: number;
  } | null>(null);
  const [columns, setColumns] = useState<BrowseColumnKey[]>(() =>
    loadVisibleColumns(),
  );
  const [dueDisplay, setDueDisplayState] = useState<DueDisplay>(() =>
    loadDueDisplay(),
  );
  const [importanceDisplay, setImportanceDisplayState] =
    useState<ImportanceDisplay>(() => loadImportanceDisplay());
  const [columnWidths, setColumnWidths] = useState(() => loadColumnWidths());
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;
  const [columnMenuTarget, setColumnMenuTarget] = useState<{
    anchor: DOMRect;
    column: BrowseCellKey;
  } | null>(null);
  const [pinnedColumn, setPinnedColumn] = useState<BrowseCellKey | null>(() =>
    loadPinnedColumn(),
  );
  const [tableWrapWidth, setTableWrapWidth] = useState(0);
  /** The widest full cell content per column on the current page, in px. */
  const [contentMinWidths, setContentMinWidths] = useState<
    Partial<Record<BrowseCellKey, number>>
  >({});
  const measureLayerRef = useRef<HTMLDivElement | null>(null);
  const columnMenuTriggerRef = useRef<HTMLElement | null>(null);
  const [rowPreview, setRowPreview] = useState<{
    row: BrowserRowOut;
    pointer: PreviewPoint;
    /** Dismissed but still mounted for one painted frame before removal. */
    dismissed: boolean;
  } | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  /** Latest pointer position inside the hovered row; read when the timer fires. */
  const previewPointerRef = useRef<PreviewPoint | null>(null);
  /** True while a preview portal is mounted, including its hidden last frame. */
  const previewPortalRef = useRef(false);
  /** Invalidates a deferred removal when a newer preview or dismissal wins. */
  const previewTokenRef = useRef(0);
  const previewRemovalFrameRef = useRef<number | null>(null);
  const previewUnmountedRef = useRef(false);
  /** The row element captured at pointerenter, validated when the timer fires. */
  const previewRowRef = useRef<{
    row: BrowserRowOut;
    element: HTMLTableRowElement;
  } | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const activeRef = useRef(active);
  activeRef.current = active;
  /** Claimed while this pane's thumbnail is visible (one preview app-wide). */
  const [previewOwner] = useState(createHoverPreviewOwner);
  const resizeRef = useRef<{
    key: BrowseWidthKey;
    startX: number;
    startWidth: number;
  } | null>(null);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() =>
    loadSavedSearches(),
  );
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [busy, setBusy] = useState(false);
  /** The docked filter strip and its draft rows. */
  const [filterStripVisible, setFilterStripVisible] = useState(false);
  const [filterRows, setFilterRows] = useState<FilterRow[] | null>(null);
  /** The applied RSD scope; the draft lives in the RSD filter row until Apply. */
  const [appliedRsd, setAppliedRsd] = useState<RsdCondition | null>(
    () => getPinnedSearch().rsd ?? null,
  );
  /** Default target day offered when an RSD row is added. */
  const [rsdDefault, setRsdDefault] = useState(() => defaultRsdDate());
  const [filterManagerOpen, setFilterManagerOpen] = useState(false);
  const [findDuplicatesOpen, setFindDuplicatesOpen] = useState(false);
  const [filterRowLimit, setFilterRowLimit] = useState(() =>
    loadFilterRowLimit(),
  );
  /** Latest Deck-sidebar selection; undefined until the first deck.selected. */
  const selectedDeckRef = useRef<string | null | undefined>(undefined);
  const [refreshToken, setRefreshToken] = useState(0);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [filtersVisible, setFiltersVisible] = useState(loadFiltersVisible);
  const [filterWidth, setFilterWidth] = useState(loadFilterWidth);
  const filterWidthRef = useRef(filterWidth);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const filterDragRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const sidebarFilterRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const [importanceLabels, setImportanceLabels] = useState<
    Array<{ tier: ImportanceTier; label: string; value: number }>
  >(DEFAULT_BROWSE_IMPORTANCE_LABELS);
  const [retentionOptions, setRetentionOptions] = useState<number[]>(
    DEFAULT_BROWSE_RETENTION_OPTIONS,
  );
  const [activeRetention, setActiveRetention] = useState<number | null>(null);
  const [tagsDialog, setTagsDialog] = useState<"add" | "remove" | null>(null);
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [deckPickerInitialId, setDeckPickerInitialId] = useState<string | null>(
    null,
  );
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** Needle committed with Enter: opens matching sections and tree ancestors. */
  const [sidebarReveal, setSidebarReveal] = useState("");
  /** Bumped on every Enter so re-pressing it re-centers the match. */
  const [revealTick, setRevealTick] = useState(0);
  const filtersRef = useRef<HTMLElement | null>(null);
  /** Last facet row clicked, used as the Shift range anchor. */
  const filterAnchorRef = useRef<{ facet: SidebarFacet; key: string } | null>(
    null,
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [collapsedTags, setCollapsedTags] = useState<Set<string>>(new Set());
  const [collapsedDecks, setCollapsedDecks] = useState<Set<string>>(new Set());
  const [sectionOrder, setSectionOrder] = useState<SidebarSectionId[]>(() =>
    loadSectionOrder(),
  );
  const [sectionStack, setSectionStack] = useState<BrowseSectionStackState>(
    () => loadBrowseSectionStack(),
  );
  const [draggingSection, setDraggingSection] =
    useState<SidebarSectionId | null>(null);
  const [sectionDrop, setSectionDrop] = useState<{
    id: SidebarSectionId;
    position: "before" | "after";
  } | null>(null);
  /** Card drop target under the pointer: `flag:4`, `deck:<id>`, `tag:<path>`. */
  const [cardDrop, setCardDrop] = useState<string | null>(null);
  /** The selection being dragged; a ref so dragstart cannot re-render the row. */
  const cardDragRef = useRef<CardDragPayload | null>(null);
  const [editorPane, setEditorPane] = useState<EditorPanePrefs>(() =>
    loadEditorPane(),
  );
  const [editorNoteId, setEditorNoteId] = useState<string | null>(null);
  const [editingNew, setEditingNew] = useState(false);
  const [editorWindowOpen, setEditorWindowOpen] = useState(false);
  const [editorWindowCardId, setEditorWindowCardId] = useState<string | null>(
    null,
  );
  // The card currently previewed by the open editor. The floating window opens
  // on it; it is a ref because reporting it must not re-render the browser.
  const editorActiveCardRef = useRef<string | null>(null);
  // The embedded pane hides while the floating editor is open; close restores
  // it only if it had been visible before.
  const editorPaneWasOpenRef = useRef(false);
  // The pager owns the embedded editor's split/preview toggle.
  const [editorPaneMode, setEditorPaneMode] = useState<"split" | "editor">(
    "split",
  );
  // One-shot: an explicit "edit" focus request is cleared after the editor
  // places the caret, so later row selections keep focus in the table.
  const [editorFocusOnOpen, setEditorFocusOnOpen] = useState(false);
  const handleEditorFocusOnOpen = useCallback(() => {
    setEditorFocusOnOpen(false);
  }, []);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const editorDragRef = useRef<{
    start: number;
    size: number;
    extent: number;
  } | null>(null);
  /** Cached settings version for the pane's open/closed preference. */
  const settingsVersionRef = useRef<number | null>(null);
  /** An explicit toggle outranks the value that arrives from the initial load. */
  const editorOpenTouchedRef = useRef(false);

  const availableFields = useMemo<AvailableField[]>(() => {
    const byName = new Map<
      string,
      { name: string; order: number; noteTypes: Set<string> }
    >();
    let order = 0;
    for (const noteType of noteTypes) {
      const fields = [...noteType.fields].sort(
        (left, right) => left.ordinal - right.ordinal,
      );
      for (const field of fields) {
        const existing = byName.get(field.name);
        if (existing) {
          existing.noteTypes.add(noteType.name);
        } else {
          byName.set(field.name, {
            name: field.name,
            order: order++,
            noteTypes: new Set([noteType.name]),
          });
        }
      }
    }
    return [...byName.values()]
      .sort((left, right) => left.order - right.order)
      .map((field) => ({
        name: field.name,
        noteTypes: [...field.noteTypes],
      }));
  }, [noteTypes]);
  const shownColumns = useMemo(
    () =>
      visibleColumns(
        columns,
        availableFields.map((field) => field.name),
      ),
    [availableFields, columns],
  );
  const deckPaths = useMemo(() => {
    const byId = new Map(decks.map((deck) => [deck.deck_id, deck]));
    return decks
      .map((deck) => ({
        id: deck.deck_id,
        path: deckPathLabel(deck, byId),
      }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }, [decks]);
  const deckIdByPath = useMemo(
    () => new Map(deckPaths.map((deck) => [deck.path, deck.id])),
    [deckPaths],
  );
  /** Every real deck under each path, for synthetic deck parents. */
  const deckSubtreeIds = useMemo(() => {
    const byPath = new Map<string, string[]>();
    for (const deck of deckPaths) {
      const parts = deck.path.split("::");
      for (let index = 1; index <= parts.length; index += 1) {
        const path = parts.slice(0, index).join("::");
        const ids = byPath.get(path);
        if (ids) {
          ids.push(deck.id);
        } else {
          byPath.set(path, [deck.id]);
        }
      }
    }
    return byPath;
  }, [deckPaths]);
  const sidebarKnownValues = useMemo(
    () =>
      buildKnownValues({
        deckPaths: deckPaths.map((deck) => deck.path),
        noteTypes: noteTypes.map((noteType) => ({
          name: noteType.name,
          key: noteType.key,
        })),
        tagNames: tags.map((tag) => tag.name),
        states: CARD_STATES,
        flags: FLAG_SEARCHES.map((entry) => Number(entry.query.slice(5))),
        today: TODAY_SEARCHES,
      }),
    [deckPaths, noteTypes, tags],
  );

  const pinActive = pinnedSearchActive(pinnedSearch);
  const effectiveGrammar = combineFilters(pinnedSearch.grammar, keywordQuery);
  const effectiveMeaning = pinnedSearch.meaning || meaningQuery;
  const searchPending =
    keywordInput !== keywordQuery ||
    (pinnedSearch.meaning !== "" ? pinnedSearch.meaning : meaningInput) !==
      meaningQuery;
  const semanticRequested = effectiveMeaning.trim() !== "";
  const semanticActive = semanticRequested && retrieval?.available === true;
  const activeFilterQuery =
    pinnedSearch.grammar !== "" ? pinnedSearch.grammar : keywordQuery;
  const keywordFilterMatch = useMemo(
    () => findFilterFragment(keywordQuery),
    [keywordQuery],
  );
  const pinFilterMatch = useMemo(
    () => findFilterFragment(pinnedSearch.grammar),
    [pinnedSearch.grammar],
  );
  const activeFilterMatch = keywordFilterMatch ?? pinFilterMatch;
  const filterBadgeCount =
    (activeFilterMatch ? countFilterRows(activeFilterMatch.rows) : 0) +
    (appliedRsd === null ? 0 : 1);
  const filterChips = activeFilterMatch
    ? describeFilterRows(activeFilterMatch.rows)
    : [];
  if (appliedRsd !== null) {
    filterChips.push(describeRsd(appliedRsd));
  }
  const filterTitle =
    filterChips.length > 0
      ? filterChips.join(" · ")
      : "Show or hide filter rows";
  const draftFilterFragment = useMemo(() => {
    if (filterRows === null || !validateFilterRows(filterRows).valid) {
      return "";
    }
    return buildFilterFragment(filterRows);
  }, [filterRows]);
  const sidebarSelection = useMemo(
    () => parseSidebarSelection(activeFilterQuery, sidebarKnownValues, matchCase),
    [activeFilterQuery, sidebarKnownValues, matchCase],
  );
  const semanticIndexCounts = semanticIndex.state.counts;
  const showSemanticIndex =
    semanticActive &&
    retrieval !== null &&
    (semanticIndexCounts.available
      ? semanticIndexCounts.indexed < semanticIndexCounts.total
      : retrieval.indexed < retrieval.total);
  pinnedSearchRef.current = pinnedSearch;
  retrievalRef.current = retrieval;
  const pageSize = searchPrefs.pageSize;
  const hasSemanticQuery = semanticActive;
  const hasCurrentSearch =
    effectiveGrammar !== "" || effectiveMeaning.trim() !== "";
  const showMatchColumn = hasSemanticQuery && semanticMatches.size > 0;
  const showSemanticCap =
    semanticActive &&
    semanticMatched !== null &&
    semanticMatched > semanticMatches.size;
  const cellOrder = useMemo<BrowseCellKey[]>(() => {
    const availableNames = new Set(
      availableFields.map((field) => field.name),
    );
    const fieldKeys = [
      ...availableFields.map((field) => fieldColumnId(field.name)),
      ...columns
        .filter(isFieldColumnId)
        .filter((id) => !availableNames.has(fieldNameOf(id))),
    ];
    const fixed = BROWSE_COLUMNS.map((column) => column.id);
    const sortIndex = fixed.indexOf("sort_field");
    const insertAt = sortIndex >= 0 ? sortIndex + 1 : 0;
    return [
      ...(showMatchColumn ? (["match"] as const) : []),
      ...fixed.slice(0, insertAt),
      ...fieldKeys,
      ...fixed.slice(insertAt),
    ];
  }, [availableFields, columns, showMatchColumn]);
  const shownCellKeys = useMemo<BrowseCellKey[]>(
    () => [
      ...(showMatchColumn ? (["match"] as const) : []),
      ...shownColumns.map((column) => column.id),
    ],
    [showMatchColumn, shownColumns],
  );
  /**
   * A column's minimum: its character floor, raised to the widest full cell
   * content on the current page. Sort Field is excluded (it fills instead) and
   * keeps its 12ch floor; Tags and field columns keep their 20ch floor.
   */
  const minWidthFor = useCallback(
    (key: BrowseCellKey): number => {
      const base = columnMinWidth(key);
      const measured = contentMinWidths[key];
      return measured !== undefined && measured > base ? measured : base;
    },
    [contentMinWidths],
  );
  const resolvedWidths = useMemo(() => {
    const widths: Partial<Record<BrowseWidthKey, number>> = {
      ...columnWidths,
    };
    // A stored width narrower than the current content still renders wide
    // enough to show it; reset returns to the measured minimum.
    for (const key of shownCellKeys) {
      if (key === "sort_field") {
        continue;
      }
      widths[key] = Math.max(columnWidth(columnWidths, key), minWidthFor(key));
    }
    if (widths.sort_field === undefined) {
      const others = shownCellKeys
        .filter((key) => key !== "sort_field")
        .reduce((sum, key) => sum + (widths[key] ?? minWidthFor(key)), 0);
      widths.sort_field = fillSortFieldWidth(
        tableWrapWidth,
        others,
        minWidthFor("sort_field"),
      );
    } else {
      widths.sort_field = Math.max(
        widths.sort_field,
        minWidthFor("sort_field"),
      );
    }
    return widths;
  }, [columnWidths, minWidthFor, shownCellKeys, tableWrapWidth]);
  const tableWidth = useMemo(
    () =>
      shownCellKeys.reduce(
        (total, key) =>
          total + (resolvedWidths[key] ?? columnWidth(columnWidths, key)),
        0,
      ),
    [columnWidths, resolvedWidths, shownCellKeys],
  );
  const pinnedCells = useMemo(
    () => visiblePinnedCells(pinnedColumn, shownCellKeys, cellOrder),
    [pinnedColumn, shownCellKeys, cellOrder],
  );
  const pinnedOffsets = useMemo(() => {
    const offsets = new Map<BrowseCellKey, number>();
    let left = 0;
    for (const key of shownCellKeys) {
      if (pinnedCells.has(key)) {
        offsets.set(key, left);
        left +=
          resolvedWidths[key] ?? columnWidth(columnWidths, key);
      }
    }
    return offsets;
  }, [columnWidths, pinnedCells, resolvedWidths, shownCellKeys]);
  const lastPinnedCell = useMemo(() => {
    let last: BrowseCellKey | null = null;
    for (const key of shownCellKeys) {
      if (pinnedCells.has(key)) {
        last = key;
      }
    }
    return last;
  }, [pinnedCells, shownCellKeys]);
  useEffect(
    () => subscribeSearchPrefs(() => setSearchPrefs(getSearchPrefs())),
    [],
  );
  useEffect(
    () => subscribeSchedulingTools(() => setSchedulingTools(getSchedulingTools())),
    [],
  );

  const wasSemanticQueryRef = useRef(false);
  useEffect(() => {
    if (hasSemanticQuery && !wasSemanticQueryRef.current) {
      if (sort !== "relevance") {
        keywordSortRef.current = { sort, direction };
        setSort("relevance");
        setDirection("asc");
      }
    } else if (!hasSemanticQuery && wasSemanticQueryRef.current) {
      if (sort === "relevance") {
        setSort(keywordSortRef.current.sort);
        setDirection(keywordSortRef.current.direction);
      }
    }
    wasSemanticQueryRef.current = hasSemanticQuery;
  }, [hasSemanticQuery, sort, direction]);

  const previousPageSizeRef = useRef(pageSize);
  useEffect(() => {
    if (previousPageSizeRef.current !== pageSize) {
      previousPageSizeRef.current = pageSize;
      setOffset(0);
    }
  }, [pageSize]);

  const refreshRetrieval = useCallback(async () => {
    try {
      setRetrieval(await client.getRetrievalStatus());
    } catch {
      setRetrieval(null);
    }
  }, [client]);

  useEffect(() => {
    void refreshRetrieval();
  }, [refreshRetrieval, refreshToken]);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      client.listDecks(),
      client.listNoteTypes(),
      client.listTags(),
      client.listImportanceLabels(),
    ])
      .then(([deckList, typeList, tagList, labels]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        setTags(tagList);
        if (labels.length > 0) {
          setImportanceLabels(labels);
        }
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(
            caught instanceof Error ? caught.message : "Could not load filters.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [client, refreshToken]);

  // Clearing the RSD date drops an RSD sort back to the previous order.
  useEffect(() => {
    if (
      appliedRsd === null &&
      (sort === "ascending_rsd" || sort === "descending_rsd")
    ) {
      setSort(previousSortRef.current.sort);
      setDirection(previousSortRef.current.direction);
      setOffset(0);
    }
  }, [appliedRsd, sort]);

  // Counts follow the active scope (query + RSD), debounced with the search.
  useEffect(() => {    let mounted = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      client
        .getBrowserCounts({
          query: effectiveGrammar,
          caseSensitive: matchCase,
          rsd: appliedRsd === null ? null : rsdToClient(appliedRsd),
        })
        .then((next) => {
          if (mounted && !controller.signal.aborted) {
            setCounts(next);
          }
        })
        .catch(() => {
          // Keep the previous counts; the rows stay useful without them.
        });
    }, 250);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [appliedRsd, client, effectiveGrammar, matchCase, refreshToken]);

  /**
   * The row window needs a fixed row height and the sticky header's height.
   * Both are measured from the live table; a page or column change can alter
   * either, and the ResizeObserver catches pane resizes in between.
   */
  const [tableMetrics, setTableMetrics] = useState({
    headerHeight: 0,
    rowHeight: DEFAULT_ROW_HEIGHT,
  });
  useLayoutEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap) {
      return;
    }
    const measure = () => {
      const header =
        wrap.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const row =
        wrap
          .querySelector<HTMLTableRowElement>("tbody tr[data-card-id]")
          ?.getBoundingClientRect().height ?? 0;
      const nextRow = row > 0 ? row : DEFAULT_ROW_HEIGHT;
      setTableMetrics((current) => {
        const headerHeight =
          Math.abs(current.headerHeight - header) > 0.5
            ? header
            : current.headerHeight;
        const rowHeight =
          Math.abs(current.rowHeight - nextRow) > 0.5
            ? nextRow
            : current.rowHeight;
        return headerHeight === current.headerHeight &&
          rowHeight === current.rowHeight
          ? current
          : { headerHeight, rowHeight };
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    const table = wrap.querySelector("table");
    if (table) {
      observer.observe(table);
    }
    return () => observer.disconnect();
  }, [page, shownCellKeys, loading]);

  const tableRowCount = page?.items.length ?? 0;
  /** A native drag holds the window still so its source row cannot unmount. */
  const [dragging, setDragging] = useState(false);
  const rowWindow = useRowWindow({
    wrapRef: tableWrapRef,
    count: tableRowCount,
    rowHeight: tableMetrics.rowHeight,
    headerHeight: tableMetrics.headerHeight,
    frozen: dragging,
  });

  /**
   * A new result set starts at the top. A background refresh keeps the
   * position, so `refreshToken` is deliberately absent.
   */
  useEffect(() => {
    const wrap = tableWrapRef.current;
    if (wrap) {
      wrap.scrollTop = 0;
    }
    rowWindow.syncScrollTop();
    // The hook reads metrics from the DOM; its identity is not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    effectiveGrammar,
    effectiveMeaning,
    appliedRsd,
    sort,
    direction,
    offset,
    pageSize,
    matchCase,
    noteIdScope,
    semanticActive,
    searchPrefs.semanticLimit,
    searchPrefs.minSimilarity,
  ]);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const generation = ++requestGenerationRef.current;
    setLoading(true);
    const run = async () => {
      let noteIds: string[] | undefined;
      const scopeIds = noteIdScope?.ids ?? null;
      const minScore = searchPrefs.minSimilarity / 100;
      if (semanticActive) {
        const cached = semanticCacheRef.current;
        if (
          cached !== null &&
          cached.meaning === effectiveMeaning &&
          cached.grammar === effectiveGrammar &&
          cached.refreshToken === refreshToken &&
          cached.limit === searchPrefs.semanticLimit &&
          cached.minScore === minScore
        ) {
          noteIds = cached.noteIds;
          setSemanticMatches(semanticRankMap(cached.hits));
          setSemanticMatched(cached.matched);
        } else {
          let hits: RetrievalHitOut[];
          let matched = 0;
          try {
            const result = await client.searchRetrieval(
              {
                query: effectiveMeaning,
                filter: effectiveGrammar,
                limit: searchPrefs.semanticLimit,
                min_score: minScore > 0 ? minScore : undefined,
              },
              { signal: controller.signal },
            );
            hits = result.items;
            matched = result.matched;
          } catch (caught) {
            if (controller.signal.aborted) {
              return;
            }
            if (
              caught instanceof FsrsCardsApiError &&
              caught.status === 503
            ) {
              await refreshRetrieval();
              if (!mounted || generation !== requestGenerationRef.current) {
                return;
              }
              setPage(null);
              setError("Semantic search is unavailable right now.");
            } else if (
              mounted &&
              generation === requestGenerationRef.current
            ) {
              setPage(null);
              setError(
                caught instanceof Error
                  ? caught.message
                  : "Semantic search failed.",
              );
            }
            return;
          }
          if (!mounted || generation !== requestGenerationRef.current) {
            return;
          }
          noteIds = [...new Set(hits.map((hit) => hit.note_id))];
          semanticCacheRef.current = {
            meaning: effectiveMeaning,
            grammar: effectiveGrammar,
            refreshToken,
            limit: searchPrefs.semanticLimit,
            minScore,
            noteIds,
            hits,
            matched,
          };
          setSemanticMatches(semanticRankMap(hits));
          setSemanticMatched(matched);
        }
        if (!mounted || generation !== requestGenerationRef.current) {
          return;
        }
        if (noteIds !== undefined && scopeIds) {
          const allowed = new Set(scopeIds);
          noteIds = noteIds.filter((id) => allowed.has(id));
        }
        if (noteIds.length === 0) {
          setPage({ total: 0, offset, limit: pageSize, items: [] });
          setError(null);
          return;
        }
      } else {
        setSemanticMatches(new Map());
        setSemanticMatched(null);
        noteIds = scopeIds ?? undefined;
      }
      const effectiveSort =
        semanticActive && noteIds && noteIds.length > 0
          ? sort
          : sort === "relevance"
            ? "sort_field"
            : sort;
      const result = await client.searchBrowserCards({
        query: effectiveGrammar,
        noteIds,
        sort: effectiveSort,
        direction,
        limit: pageSize,
        offset,
        caseSensitive: matchCase,
        rsd: appliedRsd === null ? null : rsdToClient(appliedRsd),
        signal: controller.signal,
      });
      if (!mounted || generation !== requestGenerationRef.current) {
        return;
      }
      setPage(result);
      setError(null);
    };
    run()
      .catch((caught: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (mounted && generation === requestGenerationRef.current) {
          setPage(null);
          setError(caught instanceof Error ? caught.message : "Search failed.");
        }
      })
      .finally(() => {
        if (mounted && generation === requestGenerationRef.current) {
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [
    client,
    effectiveGrammar,
    effectiveMeaning,
    appliedRsd,
    sort,
    direction,
    offset,
    refreshToken,
    semanticActive,
    refreshRetrieval,
    matchCase,
    noteIdScope,
    pageSize,
    searchPrefs.semanticLimit,
    searchPrefs.minSimilarity,
  ]);

  useEffect(
    () =>
      events.on("deck.selected", ({ deckId }) => {
        selectedDeckRef.current = deckId;
      }),
    [events],
  );

  useEffect(() => {
    const reload = () => setRefreshToken((value) => value + 1);
    const unsubscribes = [
      events.on("cards.changed", reload),
      events.on("note.saved", reload),
      events.on("note.deleted", ({ noteId }) => {
        setEditorNoteId((current) => (current === noteId ? null : current));
        setEditingNew(false);
        reload();
      }),
      events.on("library.changed", reload),
      events.on("decks.changed", reload),
      events.on("noteTypes.changed", reload),
      events.on("settings.changed", reload),
    ];
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [events]);

  // The library changed (an action, another panel, or an external edit), so a
  // previously resolved match set may no longer describe the result.
  useEffect(() => {
    if (refreshToken === 0) {
      return;
    }
    matchRequestRef.current += 1;
    matchAbortRef.current?.abort();
    matchAbortRef.current = null;
    setMatchSelection(null);
  }, [refreshToken]);

  /**
   * The card editor starts closed unless the user's account setting asks for
   * it. The setting follows the profile across devices; dock and size stay in
   * this browser's storage.
   */
  useEffect(() => {
    let cancelled = false;
    void client
      .getSettings()
      .then((settings) => {
        if (cancelled) {
          return;
        }
        settingsVersionRef.current = settings.version;
        if (!editorOpenTouchedRef.current) {
          setEditorPane((current) => ({
            ...current,
            open: settings.browser.editor_open,
          }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [client]);

  /** A drag can end anywhere; never leave a stale target highlighted. */
  useEffect(() => {
    const clear = () => {
      cardDragRef.current = null;
      setCardDrop(null);
    };
    window.addEventListener("dragend", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("blur", clear);
    };
  }, []);

  /** Center the first revealed match once the opened sections have rendered. */
  useEffect(() => {
    if (sidebarReveal === "") {
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        filtersRef.current
          ?.querySelector<HTMLElement>("[data-sidebar-match='true']")
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [sidebarReveal, revealTick]);

  // Persist widths after the interaction settles instead of on every
  // pointermove. A drag flushes immediately on pointer-up (endColumnResize);
  // keyboard and menu changes settle here. Unmount flushes the last value.
  useEffect(() => {
    if (resizeRef.current) {
      return;
    }
    const handle = window.setTimeout(() => {
      saveColumnWidths(columnWidthsRef.current);
    }, 150);
    return () => window.clearTimeout(handle);
  }, [columnWidths]);
  useEffect(
    () => () => {
      saveColumnWidths(columnWidthsRef.current);
    },
    [],
  );

  useLayoutEffect(() => {
    const element = tableWrapRef.current;
    if (!element) {
      return;
    }
    const measure = () => setTableWrapWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /**
   * Measure each column's widest full cell content with unconstrained clones.
   * The clones live off-screen and copy the cell's computed font, so the
   * measurement never depends on the table's current widths (no layout loop).
   * Sort Field is skipped: it keeps its 12ch floor and fills the pane instead.
   *
   * Only rendered rows are scanned, so minima accumulate as the window
   * reaches longer content. The accumulator resets when the page, the visible
   * columns, or the importance labels change; an empty window keeps what it
   * already measured instead of wiping the widths.
   */
  const contentScanRef = useRef<{
    page: BrowserPageOut | null;
    keys: BrowseCellKey[];
    labels: typeof importanceLabels;
    widest: Map<BrowseCellKey, number>;
  } | null>(null);

  useLayoutEffect(() => {
    const layer = measureLayerRef.current;
    const wrap = tableWrapRef.current;
    if (!layer || !wrap || shownCellKeys.length === 0) {
      return;
    }
    const keys = shownCellKeys;
    const items = page?.items ?? [];
    const itemsById = new Map(items.map((item) => [item.card_id, item]));

    const scan = () => {
      const rows = Array.from(
        wrap.querySelectorAll<HTMLTableRowElement>("tbody tr[data-card-id]"),
      );
      let state = contentScanRef.current;
      if (
        state === null ||
        state.page !== page ||
        state.keys !== keys ||
        state.labels !== importanceLabels
      ) {
        state = {
          page,
          keys,
          labels: importanceLabels,
          widest: new Map(),
        };
        contentScanRef.current = state;
      }
      layer.replaceChildren();
      if (rows.length === 0) {
        // Loading or an empty window: keep the accumulated minima.
        return;
      }
      const win = ownerWindowOf(panelRef.current);
      const doc = win.document;
      const probes: Array<{ key: BrowseCellKey; probe: HTMLElement }> = [];
      const columnStyles = new Map<BrowseCellKey, CSSStyleDeclaration>();
      for (const row of rows) {
        const id = row.getAttribute("data-card-id");
        const item = id === null ? undefined : itemsById.get(id);
        if (!item) {
          continue;
        }
        const cells = row.cells;
        for (let index = 0; index < cells.length; index += 1) {
          const key = keys[index];
          const cell = cells[index];
          if (!key || key === "sort_field" || !cell) {
            continue;
          }
          // Every cell in a column shares the same computed font (classes are
          // per column, and only the content spans change colour), so resolve
          // it once per column instead of once per cell.
          let style = columnStyles.get(key);
          if (style === undefined) {
            style = win.getComputedStyle(cell);
            columnStyles.set(key, style);
          }
          const font = style;
          const makeProbe = (text?: string) => {
            const probe = doc.createElement("span");
            probe.style.display = "inline-block";
            probe.style.padding = "0";
            probe.style.whiteSpace = "nowrap";
            probe.style.fontFamily = font.fontFamily;
            probe.style.fontSize = font.fontSize;
            probe.style.fontWeight = font.fontWeight;
            probe.style.fontStyle = font.fontStyle;
            probe.style.letterSpacing = font.letterSpacing;
            probe.style.fontVariantNumeric = font.fontVariantNumeric;
            probe.style.textTransform = font.textTransform;
            if (text === undefined) {
              for (const node of Array.from(cell.childNodes)) {
                probe.appendChild(node.cloneNode(true));
              }
            } else {
              probe.textContent = text;
            }
            layer.appendChild(probe);
            probes.push({ key, probe });
          };
          if (key === "due") {
            // Measure both representations so switching the display mode
            // never changes the column's measured minimum (and its width).
            makeProbe(formatDueDisplay(item, "date"));
            makeProbe(formatDueDisplay(item, "days"));
          } else if (key === "importance") {
            // Labels are the default and the wider form; keep their width
            // even while the values mode is active.
            makeProbe(importanceCell(item, "labels", importanceLabels));
            makeProbe(importanceCell(item, "values"));
          } else {
            makeProbe();
          }
        }
      }
      for (const { key, probe } of probes) {
        const width = Math.ceil(probe.getBoundingClientRect().width);
        if (width > (state.widest.get(key) ?? 0)) {
          state.widest.set(key, width);
        }
      }
      layer.replaceChildren();
      const next: Partial<Record<BrowseCellKey, number>> = {};
      for (const [key, width] of state.widest) {
        next[key] = width + 2 * CELL_PADDING_X + 2;
      }
      setContentMinWidths((current) => {
        const currentKeys = Object.keys(current);
        const nextKeys = Object.keys(next);
        if (
          currentKeys.length === nextKeys.length &&
          nextKeys.every(
            (key) =>
              current[key as BrowseCellKey] === next[key as BrowseCellKey],
          )
        ) {
          return current;
        }
        return next;
      });
    };

    const changedResult =
      contentScanRef.current === null ||
      contentScanRef.current.page !== page ||
      contentScanRef.current.keys !== keys ||
      contentScanRef.current.labels !== importanceLabels;
    // Scan immediately for a new result set or column layout; coalesce the
    // rescans that scrolling would otherwise cause.
    if (changedResult) {
      scan();
      return;
    }
    const timer = window.setTimeout(scan, CONTENT_SCAN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [page, importanceLabels, shownCellKeys, rowWindow.start, rowWindow.end]);

  /** A pending or visible preview is valid only while its row is still live. */
  const previewRowIsLive = useCallback(
    (
      row: BrowserRowOut,
      element: HTMLTableRowElement,
      pointer: PreviewPoint,
    ): boolean => {
      const currentPage = pageRef.current;
      if (!currentPage?.items.some((item) => item.card_id === row.card_id)) {
        return false;
      }
      if (
        !element.isConnected ||
        rowRefs.current.get(row.card_id) !== element
      ) {
        return false;
      }
      const panel = panelRef.current;
      if (
        !panel ||
        !panel.isConnected ||
        panel.getClientRects().length === 0
      ) {
        return false;
      }
      if (!activeRef.current) {
        return false;
      }
      const win = ownerWindowOf(panel);
      if (win.document.visibilityState === "hidden") {
        return false;
      }
      const under = win.document.elementFromPoint(pointer.x, pointer.y);
      return under !== null && element.contains(under);
    },
    [],
  );

  const clearRowPreview = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    previewPointerRef.current = null;
    previewRowRef.current = null;
    releaseHoverPreviewOwner(previewOwner);
    // Paint the layer away before removing it. A fixed layer with a
    // transform-scaled child can leave a stale composited tile when it is
    // detached in the same frame it was last drawn; rendering it with
    // display:none for one full frame makes the compositor damage and repaint
    // the area underneath, so the eventual removal cannot ghost.
    setRowPreview((current) =>
      current === null || current.dismissed
        ? current
        : { ...current, dismissed: true },
    );
    if (!previewPortalRef.current || previewUnmountedRef.current) {
      return;
    }
    const token = ++previewTokenRef.current;
    const win = ownerWindowOf(panelRef.current);
    if (previewRemovalFrameRef.current !== null) {
      win.cancelAnimationFrame(previewRemovalFrameRef.current);
    }
    previewRemovalFrameRef.current = win.requestAnimationFrame(() => {
      // The second frame guarantees the hidden layer was painted first.
      previewRemovalFrameRef.current = win.requestAnimationFrame(() => {
        previewRemovalFrameRef.current = null;
        if (previewTokenRef.current !== token) {
          return;
        }
        previewPortalRef.current = false;
        setRowPreview(null);
      });
    });
  }, [previewOwner]);

  const scheduleRowPreview = useCallback(
    (
      row: BrowserRowOut,
      element: HTMLTableRowElement,
      pointer: PreviewPoint,
    ) => {
      clearRowPreview();
      previewPointerRef.current = pointer;
      previewRowRef.current = { row, element };
      previewTimerRef.current = window.setTimeout(() => {
        previewTimerRef.current = null;
        const latest = previewPointerRef.current ?? pointer;
        const pending = previewRowRef.current;
        if (
          pending === null ||
          !previewRowIsLive(pending.row, pending.element, latest)
        ) {
          previewPointerRef.current = null;
          previewRowRef.current = null;
          return;
        }
        // Claim before rendering so another pane cannot paint its own preview
        // in the same commit; the state update follows immediately.
        claimHoverPreviewOwner(previewOwner);
        previewTokenRef.current += 1;
        previewPortalRef.current = true;
        setRowPreview({
          row: pending.row,
          pointer: latest,
          dismissed: false,
        });
      }, searchPrefs.hoverPreviewDelayMs);
    },
    [
      clearRowPreview,
      previewOwner,
      previewRowIsLive,
      searchPrefs.hoverPreviewDelayMs,
    ],
  );

  useEffect(() => {
    // StrictMode's simulated remount runs the cleanup below; reset the flag so
    // the deferred removal is not silently disabled for the live instance.
    previewUnmountedRef.current = false;
    return () => {
      previewUnmountedRef.current = true;
      clearRowPreview();
      if (previewRemovalFrameRef.current !== null) {
        ownerWindowOf(panelRef.current).cancelAnimationFrame(
          previewRemovalFrameRef.current,
        );
        previewRemovalFrameRef.current = null;
      }
    };
  }, [clearRowPreview]);

  useEffect(() => {
    clearRowPreview();
  }, [
    clearRowPreview,
    page,
    refreshToken,
    keywordQuery,
    meaningQuery,
    columns,
    sort,
    direction,
  ]);

  useEffect(() => {
    if (!active) {
      clearRowPreview();
    }
  }, [active, clearRowPreview]);

  useEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap) {
      return;
    }
    const dismiss = () => clearRowPreview();
    wrap.addEventListener("scroll", dismiss, { passive: true });
    return () => wrap.removeEventListener("scroll", dismiss);
  }, [clearRowPreview]);

  // A preview whose row leaves the rendered window is no longer anchored.
  useEffect(() => {
    const previewed = previewRowRef.current?.row ?? rowPreview?.row ?? null;
    if (previewed === null) {
      return;
    }
    const index = (page?.items ?? []).findIndex(
      (row) => row.card_id === previewed.card_id,
    );
    if (index >= 0 && (index < rowWindow.start || index >= rowWindow.end)) {
      clearRowPreview();
    }
  }, [clearRowPreview, page, rowPreview, rowWindow.start, rowWindow.end]);

  /** One thumbnail app-wide, across split panes and detached windows. */
  useEffect(
    () =>
      subscribeHoverPreviewOwner((owner) => {
        if (owner !== null && owner !== previewOwner) {
          clearRowPreview();
        }
      }),
    [clearRowPreview, previewOwner],
  );

  /**
   * Opening or retargeting the card editor resizes the table beneath a
   * stationary pointer; no pointer event fires, so the thumbnail would stay
   * anchored to a row that moved. Any editor-open path dismisses it centrally.
   */
  useLayoutEffect(() => {
    if (
      editorPane.open ||
      editorWindowOpen ||
      editorNoteId !== null ||
      editingNew
    ) {
      clearRowPreview();
    }
  }, [
    clearRowPreview,
    editorPane.open,
    editorWindowOpen,
    editorNoteId,
    editingNew,
  ]);

  /**
   * Any click, pointer-down, Escape, blur, hidden document, or table resize
   * dismisses the thumbnail — and cancels a pending reveal. The listeners stay
   * attached for the panel's lifetime, so a timer cannot survive an interaction
   * that happened before the thumbnail appeared.
   */
  useEffect(() => {
    const win = ownerWindowOf(panelRef.current);
    const doc = win.document;
    const dismiss = () => clearRowPreview();
    const onVisibility = () => {
      if (doc.hidden) {
        dismiss();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };
    doc.addEventListener("pointerdown", dismiss, true);
    doc.addEventListener("click", dismiss, true);
    doc.addEventListener("visibilitychange", onVisibility);
    win.addEventListener("keydown", onKeyDown);
    win.addEventListener("blur", dismiss);
    return () => {
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("click", dismiss, true);
      doc.removeEventListener("visibilitychange", onVisibility);
      win.removeEventListener("keydown", onKeyDown);
      win.removeEventListener("blur", dismiss);
    };
  }, [clearRowPreview]);

  useEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap || typeof ResizeObserver !== "function") {
      return;
    }
    // Capture the size before observing: the first ResizeObserver callback
    // reports it unchanged, which must not dismiss the fresh thumbnail.
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    const observer = new ResizeObserver(() => {
      if (wrap.clientWidth !== width || wrap.clientHeight !== height) {
        clearRowPreview();
      }
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [clearRowPreview]);
  useEffect(() => {
    return () => {
      clearLiveTimer();
      requestGenerationRef.current += 1;
      matchRequestRef.current += 1;
      matchAbortRef.current?.abort();
      matchAbortRef.current = null;
    };
  }, []);

  useEffect(() => subscribeMatchCase(setMatchCaseState), []);
  useEffect(
    () => subscribePinnedSearch(() => setPinnedSearch(getPinnedSearch())),
    [],
  );

  function reload() {
    clearRowPreview();
    setRefreshToken((value) => value + 1);
  }

  /** Every panel message clears any stale inline Undo/Redo link. */
  function showMessage(
    text: string | null,
    action: "undo" | "redo" | null = null,
  ) {
    setMessage(text);
    setMessageAction(action);
  }

  function clearLiveTimer() {
    if (liveTimerRef.current !== null) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
  }

  function scheduleLiveSearch(nextKeyword: string, nextMeaning: string) {
    clearLiveTimer();
    liveTimerRef.current = setTimeout(() => {
      liveTimerRef.current = null;
      if (nextKeyword !== keywordQuery || nextMeaning !== meaningQuery) {
        applySearchState(nextKeyword, nextMeaning);
      }
    }, LIVE_SEARCH_DELAY_MS);
  }

  function updateKeywordInput(next: string) {
    setKeywordInput(next);
    if (liveSearch) {
      scheduleLiveSearch(next, meaningInput);
    }
  }

  function updateMeaningInput(next: string) {
    setMeaningInput(next);
    if (liveSearch) {
      scheduleLiveSearch(keywordInput, next);
    }
  }

  function focusMeaningSearch() {
    meaningInputRef.current?.focus();
  }

  function toggleMatchCase() {
    const next = !matchCase;
    setMatchCase(next);
    setMatchCaseState(next);
    setOffset(0);
    setSelected([]);
  }

  function toggleLiveSearch() {
    const next = !liveSearch;
    setLiveSearch(next);
    saveLiveSearch(next);
    if (!next) {
      clearLiveTimer();
      return;
    }
    if (keywordInput !== keywordQuery || meaningInput !== meaningQuery) {
      scheduleLiveSearch(keywordInput, meaningInput);
    }
  }

  function resetViewState() {
    matchRequestRef.current += 1;
    matchAbortRef.current?.abort();
    matchAbortRef.current = null;
    setMatchSelection(null);
    setOffset(0);
    setSelected([]);
    showMessage(null);
    anchorRef.current = null;
    setFocusedCardId(null);
    setRowMenu(null);
  }

  function clearSelection() {
    matchRequestRef.current += 1;
    matchAbortRef.current?.abort();
    matchAbortRef.current = null;
    setMatchSelection(null);
    setSelected([]);
    anchorRef.current = null;
    setFocusedCardId(null);
  }

  /**
   * Resolve every row matching the current search, page by page.
   *
   * The table keeps its 200-row ceiling; this fills the action selection, not
   * the table. Loading the rows (rather than ids alone) keeps flag, suspension,
   * and marked state available to the action bar and menus. The selection is
   * bounded so an unbounded search cannot pull the whole library into memory;
   * larger sets remain available to Transfer's unbounded Search export scope.
   */
  async function selectAllMatching() {
    if (busy || loading || page === null) {
      return;
    }
    const total = page.total;
    if (total === 0) {
      return;
    }
    if (total > MATCH_SELECTION_MAX) {
      setError(
        `This search matches ${total.toLocaleString()} cards. Selecting all matching cards is limited to ${MATCH_SELECTION_MAX.toLocaleString()}; narrow the search, or export the whole set from Transfer → Export → Scope: Search.`,
      );
      return;
    }
    const requestId = ++matchRequestRef.current;
    matchAbortRef.current?.abort();
    const controller = new AbortController();
    matchAbortRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      const scopeIds = noteIdScope?.ids ?? null;
      let noteIds: string[] | undefined;
      if (semanticActive) {
        const semanticIds = semanticCacheRef.current?.noteIds ?? [];
        noteIds = scopeIds
          ? semanticIds.filter((id) => scopeIds.includes(id))
          : semanticIds;
      } else {
        noteIds = scopeIds ?? undefined;
      }
      if (semanticActive && (noteIds === undefined || noteIds.length === 0)) {
        // An empty note_ids list would remove the filter and select the whole
        // library; refuse instead of widening the user's search.
        setError("The semantic result is not ready yet. Run the search again.");
        return;
      }
      const effectiveSort =
        semanticActive && noteIds && noteIds.length > 0
          ? sort
          : sort === "relevance"
            ? "sort_field"
            : sort;
      const rows: BrowserRowOut[] = [];
      const seen = new Set<string>();
      let offset = 0;
      while (offset < total) {
        const result = await client.searchBrowserCards({
          query: effectiveGrammar,
          noteIds,
          sort: effectiveSort,
          direction,
          limit: MATCH_FETCH_PAGE,
          offset,
          caseSensitive: matchCase,
          rsd: appliedRsd === null ? null : rsdToClient(appliedRsd),
          signal: controller.signal,
        });
        if (matchRequestRef.current !== requestId) {
          return;
        }
        for (const item of result.items) {
          if (!seen.has(item.card_id)) {
            seen.add(item.card_id);
            rows.push(item);
          }
        }
        if (result.items.length === 0) {
          break;
        }
        offset += result.items.length;
      }
      if (matchRequestRef.current !== requestId) {
        return;
      }
      setMatchSelection({ rows, total });
      setSelected([]);
      anchorRef.current = null;
      setFocusedCardId(null);
      showMessage(
        rows.length === total
          ? `Selected all ${total} matching cards.`
          : `Selected ${rows.length} of ${total} matching cards; the result changed while loading.`,
      );
    } catch (caught) {
      if (controller.signal.aborted) {
        return;
      }
      if (matchRequestRef.current === requestId) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not select all matching cards.",
        );
      }
    } finally {
      if (matchRequestRef.current === requestId || controller.signal.aborted) {
        if (matchAbortRef.current === controller) {
          matchAbortRef.current = null;
        }
        setBusy(false);
      }
    }
  }

  /** Replace the complete working search: grammar and meaning together. */
  function applySearchState(nextKeyword: string, nextMeaning: string) {
    clearLiveTimer();
    setNoteIdScope(null);
    setKeywordQuery(nextKeyword);
    setKeywordInput(nextKeyword);
    setMeaningQuery(nextMeaning);
    setMeaningInput(nextMeaning);
    filterAnchorRef.current = null;
    resetViewState();
  }

  /** Replace the grammar layer only; the meaning layer is preserved. */
  function applyKeyword(next: string) {
    clearLiveTimer();
    setNoteIdScope(null);
    setKeywordQuery(next);
    setKeywordInput(next);
    filterAnchorRef.current = null;
    resetViewState();
  }

  function updatePinnedSearch(next: PinnedSearch) {
    setPinnedSearch(savePinnedSearch(next));
    filterAnchorRef.current = null;
    resetViewState();
  }

  function pinCurrentSearch() {
    const next: PinnedSearch = {
      grammar: effectiveGrammar,
      meaning: effectiveMeaning,
      rsd: appliedRsd,
    };
    if (!pinnedSearchActive(next)) {
      return;
    }
    updatePinnedSearch(next);
    applySearchState("", "");
  }

  function unpinSearch() {
    if (!pinActive) {
      return;
    }
    const nextKeyword = combineFilters(pinnedSearch.grammar, keywordQuery);
    const nextMeaning = pinnedSearch.meaning || meaningQuery;
    updatePinnedSearch(EMPTY_PINNED_SEARCH);
    setAppliedRsd(null);
    applySearchState(nextKeyword, nextMeaning);
  }

  /**
   * A section-title click returns to the whole collection. It clears the pin and
   * both working layers in one step; when none is active the click is a no-op.
   */
  function resetToFullCollection() {
    if (
      !pinActive &&
      noteIdScope === null &&
      keywordQuery.trim() === "" &&
      meaningQuery.trim() === ""
    ) {
      return;
    }
    if (pinActive) {
      updatePinnedSearch(EMPTY_PINNED_SEARCH);
    }
    setAppliedRsd(null);
    applySearchState("", "");
  }

  // The shell can open Browse from the Decks sidebar (Browser action or a
  // Today row). It either hands the request to this already-mounted panel or
  // leaves a pending intent for the mount effect.
  const applySearchStateRef = useRef(applySearchState);
  applySearchStateRef.current = applySearchState;

  useEffect(() => {
    const applyIntent = (intent: BrowseSearchIntent) => {
      if (intent.query !== undefined || intent.meaning !== undefined) {
        const meaning = intent.meaning ?? "";
        if (meaning !== "" && retrievalRef.current?.available !== true) {
          applySearchStateRef.current(intent.query ?? "", "");
          showMessage(
            "Semantic search is unavailable; showing keyword results.",
          );
        } else {
          if (pinnedSearchActive(pinnedSearchRef.current)) {
            setPinnedSearch(savePinnedSearch(EMPTY_PINNED_SEARCH));
          }
          applySearchStateRef.current(intent.query ?? "", meaning);
        }
      }
      if (intent.focusSearch) {
        window.requestAnimationFrame(() =>
          searchInputRef.current?.focus(),
        );
      }
      if (intent.focusMeaning) {
        window.requestAnimationFrame(() => meaningInputRef.current?.focus());
      }
    };
    const pending = takePendingBrowseSearchIntent();
    if (pending) {
      applyIntent(pending);
    }
    return events.on("browse.searchIntent", applyIntent);
  }, [events]);

  useEffect(() => {
    const applyNotesIntent = (intent: BrowseNotesIntent) => {
      if (pinnedSearchActive(pinnedSearchRef.current)) {
        setPinnedSearch(savePinnedSearch(EMPTY_PINNED_SEARCH));
      }
      applySearchStateRef.current("", "");
      setNoteIdScope({
        ids: [...new Set(intent.noteIds)],
        total: Math.max(intent.total, intent.noteIds.length),
      });
    };
    const pending = takePendingBrowseNotesIntent();
    if (pending) {
      applyNotesIntent(pending);
    }
    return events.on("browse.notesIntent", applyNotesIntent);
  }, [events]);

  const openSemanticIndexRef = useRef(semanticIndex.openDialog);
  openSemanticIndexRef.current = semanticIndex.openDialog;
  useEffect(() => {
    const open = () => openSemanticIndexRef.current();
    if (takePendingSemanticIndexIntent()) {
      open();
    }
    return events.on("browse.semanticIndexIntent", open);
  }, [events]);

  const semanticPhaseRef = useRef(semanticIndex.state.phase);
  useEffect(() => {
    const previous = semanticPhaseRef.current;
    semanticPhaseRef.current = semanticIndex.state.phase;
    if (
      previous === "running" &&
      semanticIndex.state.phase !== "running"
    ) {
      void refreshRetrieval();
      setRefreshToken((value) => value + 1);
    }
  }, [refreshRetrieval, semanticIndex.state.phase]);

  function applySavedSearch(search: SavedSearch) {
    if (pinActive) {
      updatePinnedSearch(EMPTY_PINNED_SEARCH);
    }
    setAppliedRsd(search.rsd ?? null);
    applySearchState(search.query, search.semantic ?? "");
  }

  /** A manager Load also brings the strip draft in line with the saved query. */
  function loadSavedSearch(search: SavedSearch) {
    applySavedSearch(search);
    const match = findFilterFragment(search.query);
    setFilterRows(
      rowsWithRsd(
        match !== null ? match.rows : [],
        search.rsd ?? null,
      ),
    );
  }

  function currentFilterExpression(): string {
    return pinnedSearch.grammar !== "" ? pinnedSearch.grammar : keywordQuery;
  }

  function writeFilterExpression(next: string) {
    if (pinnedSearch.grammar !== "") {
      updatePinnedSearch({ ...pinnedSearch, grammar: next });
    } else {
      applyKeyword(next);
    }
  }

  /** The deck the modal should treat as current, derived from shell context. */
  function currentDeckPathForFilter(): string | null {
    const byId = new Map(deckPaths.map((deck) => [deck.id, deck.path]));
    const raw = selectedDeckRef.current;
    const selectedDeck =
      raw === undefined
        ? undefined
        : raw === null
          ? null
          : byId.get(raw) ?? undefined;
    const reviewId = getReviewScope().deckId;
    const cardId = getReviewCardDeck();
    return resolveDefaultDeckPath({
      selectedDeck,
      reviewDeck: reviewId === null ? null : byId.get(reviewId) ?? undefined,
      cardDeck: cardId === null ? null : byId.get(cardId) ?? undefined,
      deckPaths: deckPaths.map((deck) => deck.path),
    });
  }

  function initialFilterRows(): FilterRow[] {
    let base: FilterRow[];
    if (activeFilterMatch !== null) {
      base = activeFilterMatch.rows;
    } else {
      const stored = loadFilterRows();
      base =
        stored !== null
          ? stored
          : defaultFilterRows(currentDeckPathForFilter());
    }
    return appliedRsd === null ? base : rowsWithRsd(base, appliedRsd);
  }

  function toggleFilterStrip(): void {
    if (filterStripVisible) {
      setFilterStripVisible(false);
      return;
    }
    setFilterRowLimit(loadFilterRowLimit());
    if (filterRows === null) {
      setFilterRows(initialFilterRows());
    }
    setFilterStripVisible(true);
  }

  function filterTarget(): {
    pin: boolean;
    layer: string;
    match: FilterFragmentMatch | null;
  } {
    const pin = keywordFilterMatch === null && pinFilterMatch !== null;
    return {
      pin,
      layer: pin ? pinnedSearch.grammar : keywordQuery,
      match: pin ? pinFilterMatch : keywordFilterMatch,
    };
  }

  function applyFilterRows(rows: FilterRow[], fragment: string): void {
    const target = filterTarget();
    const base =
      target.match !== null
        ? removeFilterFragment(target.layer, target.match)
        : target.layer;
    const next = composeFilterFragment(fragment, base);
    const nextRsd = rsdFromRows(rows);
    if (target.pin) {
      updatePinnedSearch({ ...pinnedSearch, grammar: next, rsd: nextRsd });
    } else {
      applyKeyword(next);
    }
    setAppliedRsd(nextRsd);
    saveFilterRows(rows);
    setFilterRows(rows);
  }

  function clearFilterRows(): void {
    const target = filterTarget();
    if (target.match !== null) {
      const next = removeFilterFragment(target.layer, target.match);
      if (target.pin) {
        updatePinnedSearch({ ...pinnedSearch, grammar: next, rsd: null });
      } else {
        applyKeyword(next);
      }
    }
    setAppliedRsd(null);
    const reset: FilterRow[] = [];
    setFilterRows(reset);
    saveFilterRows(reset);
  }

  const previewFilterRows = useCallback(
    async (
      fragment: string,
      rsd: RsdCondition | null,
      signal: AbortSignal,
    ): Promise<number | null> => {
      const target = filterTarget();
      const base =
        target.match !== null
          ? removeFilterFragment(target.layer, target.match)
          : target.layer;
      const next = composeFilterFragment(fragment, base);
      const query = target.pin
        ? combineFilters(next, keywordQuery)
        : combineFilters(pinnedSearch.grammar, next);
      try {
        const page = await client.searchBrowserCards({
          query,
          limit: 1,
          sort: "none",
          direction: "asc",
          caseSensitive: matchCase,
          rsd: rsd === null ? null : rsdToClient(rsd),
          signal,
        });
        return page.total;
      } catch {
        return null;
      }
    },
    [
      client,
      keywordFilterMatch,
      keywordQuery,
      matchCase,
      pinFilterMatch,
      pinnedSearch.grammar,
    ],
  );

  /** Facet rows currently rendered in the sidebar, in visual order. */
  function renderedFilterRows(): RenderedFilterRow[] {
    const root = filtersRef.current;
    if (root === null) {
      return [];
    }
    const rows: RenderedFilterRow[] = [];
    for (const element of root.querySelectorAll<HTMLElement>(
      "[data-filter-facet][data-filter-key]",
    )) {
      const facet = element.dataset.filterFacet;
      const key = element.dataset.filterKey;
      if (facet !== undefined && key !== undefined && isSidebarFacet(facet)) {
        rows.push({ facet, key });
      }
    }
    return rows;
  }

  function rowState(facet: SidebarFacet, key: string) {
    return selectionState(sidebarSelection, facet, key);
  }

  function rowTarget(facet: SidebarFacet, value: FacetValue): FilterTarget {
    return { facet, value };
  }

  /**
   * A facet row click: plain replaces everything, Alt toggles exclusion, Shift
   * replaces the section with the rendered range, and Ctrl/Cmd toggles inclusion.
   */
  function applyFilterTarget(
    target: FilterTarget,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) {
    event.preventDefault();
    const current = parseSidebarSelection(
      currentFilterExpression(),
      sidebarKnownValues,
      matchCase,
    );
    const nextAnchor = { facet: target.facet, key: target.value.key };

    if (event.altKey) {
      writeFilterExpression(
        serializeSidebarSelection(
          toggleSelection(current, target, "exclude"),
        ),
      );
      filterAnchorRef.current = nextAnchor;
      return;
    }

    if (event.shiftKey) {
      const anchor = filterAnchorRef.current;
      const range = rangeInFacet(
        renderedFilterRows(),
        anchor ?? nextAnchor,
        nextAnchor,
      );
      if (!range.usedAnchor) {
        // The anchor is missing or in another section: add just the target.
        writeFilterExpression(
          serializeSidebarSelection(includeTargets(current, [target])),
        );
        filterAnchorRef.current = nextAnchor;
        return;
      }
      const values: FacetValue[] = [];
      for (const row of range.rows) {
        const value = sidebarKnownValues.targets[row.facet].get(row.key);
        if (value !== undefined) {
          values.push(value);
        }
      }
      writeFilterExpression(
        serializeSidebarSelection(
          setFacetRange(
            current,
            target.facet,
            values.length > 0 ? values : [target.value],
          ),
        ),
      );
      // Windows-style: a consecutive Shift-click extends from the same anchor.
      filterAnchorRef.current = anchor ?? nextAnchor;
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      writeFilterExpression(
        serializeSidebarSelection(
          toggleSelection(current, target, "include"),
        ),
      );
      filterAnchorRef.current = nextAnchor;
      return;
    }

    const filterMatch = findFilterFragment(currentFilterExpression());
    writeFilterExpression(
      filterMatch !== null
        ? composeFilterFragment(filterMatch.fragment, target.value.include)
        : target.value.include,
    );
    filterAnchorRef.current = nextAnchor;
  }

  const sidebarNeedle = sidebarSearch.trim().toLowerCase();
  /**
   * The filter result feeds the tree builders below, so it must keep a stable
   * identity between renders that do not touch the sidebar text. Without the
   * memo, every keystroke rebuilt the tag/deck trees and every row render
   * rebuilt these lists.
   */
  const visibleSavedSearches = useMemo(
    () =>
      savedSearches.filter(
        (search) =>
          sidebarNeedle === "" ||
          search.name.toLowerCase().includes(sidebarNeedle),
      ),
    [savedSearches, sidebarNeedle],
  );
  const visibleToday = useMemo(
    () =>
      TODAY_SEARCHES.filter(
        (entry) =>
          sidebarNeedle === "" ||
          entry.label.toLowerCase().includes(sidebarNeedle),
      ),
    [sidebarNeedle],
  );
  const visibleFlags = useMemo(
    () =>
      FLAG_SEARCHES.filter(
        (entry) =>
          sidebarNeedle === "" ||
          entry.label.toLowerCase().includes(sidebarNeedle),
      ),
    [sidebarNeedle],
  );
  const visibleStates = useMemo(
    () =>
      CARD_STATES.filter(
        (entry) =>
          sidebarNeedle === "" ||
          entry.label.toLowerCase().includes(sidebarNeedle),
      ),
    [sidebarNeedle],
  );
  const visibleDecks = useMemo(
    () =>
      deckPaths.filter(
        (deck) =>
          sidebarNeedle === "" ||
          deck.path.toLowerCase().includes(sidebarNeedle),
      ),
    [deckPaths, sidebarNeedle],
  );
  const visibleNoteTypes = useMemo(
    () =>
      noteTypes.filter(
        (noteType) =>
          sidebarNeedle === "" ||
          noteType.name.toLowerCase().includes(sidebarNeedle),
      ),
    [noteTypes, sidebarNeedle],
  );
  const visibleTags = useMemo(
    () =>
      tags.filter(
        (tag) =>
          sidebarNeedle === "" ||
          tag.name.toLowerCase().includes(sidebarNeedle),
      ),
    [tags, sidebarNeedle],
  );
  const revealing = sidebarReveal !== "";
  /**
   * Ancestors of a match, which must open for the match to be visible. The
   * matched rows themselves keep whatever collapse state the user chose, so
   * revealing only reaches the level where the term is.
   */
  const revealOpenPaths = useMemo(() => {
    if (!revealing) {
      return new Set<string>();
    }
    const paths = new Set<string>();
    const addAncestors = (path: string) => {
      if (!path.toLowerCase().includes(sidebarReveal)) {
        return;
      }
      const parts = path.split("::");
      for (let index = 0; index < parts.length - 1; index += 1) {
        paths.add(parts.slice(0, index + 1).join("::"));
      }
    };
    visibleDecks.forEach((deck) => addAncestors(deck.path));
    visibleTags.forEach((tag) => addAncestors(tag.name));
    return paths;
  }, [revealing, sidebarReveal, visibleDecks, visibleTags]);
  const tagTree = useMemo(() => buildTagTree(visibleTags), [visibleTags]);

  // Stable row callbacks: memoized tag rows keep them across unrelated renders,
  // while the refs always point at the current selection and drag handlers.
  const tagFilterRef = useRef<
    (path: string, event: ReactMouseEvent<HTMLButtonElement>) => void
  >(() => {});
  tagFilterRef.current = (path, event) => {
    applyFilterTarget({ facet: "tags", value: tagFacetValue(path) }, event);
  };
  const handleTagFilter = useCallback(
    (path: string, event: ReactMouseEvent<HTMLButtonElement>) =>
      tagFilterRef.current(path, event),
    [],
  );
  const tagContextRef = useRef<
    (
      path: string,
      total: number,
      event: ReactMouseEvent<HTMLButtonElement>,
    ) => void
  >(() => {});
  tagContextRef.current = (path, total, event) => {
    openTreeReviewMenu(event, tagReviewTarget({ path, total, busy }));
  };
  const handleTagContextMenu = useCallback(
    (
      path: string,
      total: number,
      event: ReactMouseEvent<HTMLButtonElement>,
    ) => tagContextRef.current(path, total, event),
    [],
  );
  const tagToggleRef = useRef<(path: string) => void>(() => {});
  tagToggleRef.current = (path) => toggleTagNode(path);
  const handleTagToggle = useCallback(
    (path: string) => tagToggleRef.current(path),
    [],
  );
  const tagDragRef = useRef({
    over: dragOverCardTarget,
    leave: leaveCardTarget,
    drop: dropCardsOnTag,
  });
  tagDragRef.current = {
    over: dragOverCardTarget,
    leave: leaveCardTarget,
    drop: dropCardsOnTag,
  };
  const handleTagDragOver = useCallback(
    (key: string, event: ReactDragEvent<HTMLElement>) =>
      tagDragRef.current.over(key, event),
    [],
  );
  const handleTagDragLeave = useCallback(
    (key: string, event: ReactDragEvent<HTMLElement>) =>
      tagDragRef.current.leave(key, event),
    [],
  );
  const handleTagDrop = useCallback(
    (path: string, event: ReactDragEvent<HTMLElement>) =>
      tagDragRef.current.drop(path, event),
    [],
  );
  /**
   * A `::` tree synthesizes parent rows that may not be real tags. Only a real
   * tag row is a drop target; dropping on a synthetic parent would create a
   * tag that no note carries.
   */
  const tagNames = useMemo(
    () => new Set(tags.map((tag) => tag.name)),
    [tags],
  );
  const deckTree = useMemo(
    () => buildDeckTree(visibleDecks.map((deck) => deck.path)),
    [visibleDecks],
  );

  function toggleDeckNode(path: string) {
    setCollapsedDecks((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  /** Nested deck tree: `Parent::Child` decks indent under their parent. */
  function renderDeckNodes(nodes: DeckTreeNode[], depth: number): ReactNode {
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const collapsed =
        collapsedDecks.has(node.path) && !revealOpenPaths.has(node.path);
      const term = deckSearch(node.path);
      const value = deckFacetValue(node.path);
      const state = rowState("decks", value.key);
      const target = rowTarget("decks", value);
      const deckId = deckIdByPath.get(node.path);
      const dropKey = deckId === undefined ? null : `deck:${deckId}`;
      const dropping = dropKey !== null && cardDrop === dropKey;
      return (
        <div key={node.path}>
          <div
            className={
              dropping
                ? `${styles.tagNode} ${styles.cardDropTarget}`
                : styles.tagNode
            }
            style={depth === 0 ? undefined : { paddingLeft: depth * 12 }}
            {...(deckId === undefined
              ? {}
              : {
                  "data-deck-path": node.path,
                  onDragOver: (event: ReactDragEvent<HTMLDivElement>) =>
                    dragOverCardTarget(`deck:${deckId}`, event),
                  onDragLeave: (event: ReactDragEvent<HTMLDivElement>) =>
                    leaveCardTarget(`deck:${deckId}`, event),
                  onDrop: (event: ReactDragEvent<HTMLDivElement>) =>
                    dropCardsOnDeck(deckId, node.path, event),
                })}
          >
            {hasChildren ? (
              <button
                type="button"
                className={styles.tagToggle}
                aria-label={`${collapsed ? "Expand" : "Collapse"} ${node.path}`}
                aria-expanded={!collapsed}
                onClick={() => toggleDeckNode(node.path)}
              >
                {collapsed ? "▸" : "▾"}
              </button>
            ) : (
              <span className={styles.tagToggleSpacer} aria-hidden="true" />
            )}
            <FilterButton
              label={`${node.segment}${countSuffix(counts?.decks[node.path])}`}
              query={term}
              active={state === "included"}
              excluded={state === "excluded"}
              selectionTarget={target}
                            highlight={
                revealing && node.path.toLowerCase().includes(sidebarReveal)
              }
              nearToggle
              onClick={(event) => applyFilterTarget(target, event)}
              onContextMenu={(event) =>
                openTreeReviewMenu(
                  event,
                  deckReviewTarget({
                    path: node.path,
                    deckId,
                    subtreeIds: deckSubtreeIds.get(node.path) ?? [],
                    count: counts?.decks[node.path],
                    busy,
                  }),
                )
              }
            />
          </div>
          {hasChildren && !collapsed
            ? renderDeckNodes(node.children, depth + 1)
            : null}
        </div>
      );
    });
  }

  function toggleTagNode(path: string) {
    setCollapsedTags((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function applySectionOrder(next: SidebarSectionId[]) {
    setSectionOrder(next);
    saveSectionOrder(next);
  }

  function startSectionDrag(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLButtonElement>,
  ) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", id);
    setDraggingSection(id);
  }

  function dragOverSection(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLElement>,
  ) {
    if (!draggingSection) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const position = sectionDropPosition(event.currentTarget, event.clientY);
    setSectionDrop((current) =>
      current?.id === id && current.position === position
        ? current
        : { id, position },
    );
  }

  function leaveSection(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLElement>,
  ) {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) {
      return;
    }
    setSectionDrop((current) => (current?.id === id ? null : current));
  }

  function dropSection(id: SidebarSectionId, event: ReactDragEvent<HTMLElement>) {
    event.preventDefault();
    const dragged = draggingSection;
    if (!dragged) {
      return;
    }
    const position =
      sectionDrop?.id === id
        ? sectionDrop.position
        : sectionDropPosition(event.currentTarget, event.clientY);
    setDraggingSection(null);
    setSectionDrop(null);
    applySectionOrder(moveSection(sectionOrder, dragged, id, position));
  }

  function endSectionDrag() {
    setDraggingSection(null);
    setSectionDrop(null);
  }

  function moveSectionBy(id: SidebarSectionId, delta: -1 | 1) {
    applySectionOrder(shiftSection(sectionOrder, id, delta));
  }

  function updateSectionStack(
    update: (current: BrowseSectionStackState) => BrowseSectionStackState,
  ) {
    setSectionStack((current) => {
      const next = update(current);
      saveBrowseSectionStack(next);
      return next;
    });
  }

  function toggleSidebarSection(id: BrowseSectionId) {
    // A section opened only by the search reveal closes without changing the
    // user's saved collapse preference.
    const revealOnly =
      revealOpenSections.has(id) && !sectionStack[id].expanded;
    if (revealing) {
      setSidebarReveal("");
    }
    if (revealOnly) {
      return;
    }
    updateSectionStack((current) => toggleBrowseSection(current, id));
  }

  function collapseAllSidebarSections() {
    setSidebarReveal("");
    updateSectionStack(collapseAllBrowseSections);
  }

  function expandAllSidebarSections() {
    setSidebarReveal("");
    updateSectionStack(expandAllBrowseSections);
  }

  /**
   * Only the five content sections are reorderable; Saved Searches and Today
   * stay pinned above them. Their inner rows never take part in this drag.
   */
  function renderSectionBody(id: SidebarSectionId): ReactNode {
    switch (id) {
      case "flags":
        return visibleFlags.map((entry) => {
          const flag = Number(entry.query.slice(5));
          const dropKey = `flag:${flag}`;
          const value = flagFacetValue(flag);
          const state = rowState("flags", value.key);
          const target = rowTarget("flags", value);
          return (
            <FilterButton
              key={entry.query}
              label={`${entry.label}${countSuffix(
                counts?.flags[entry.query.slice(5)],
              )}`}
              query={entry.query}
              active={state === "included"}
              excluded={state === "excluded"}
              selectionTarget={target}
                            highlight={revealing}
              dot={
                entry.query === "flag:0" ? undefined : flagColor(flag)
              }
              dataFlag={flag}
              dropActive={cardDrop === dropKey}
              onDragOver={(event) => dragOverCardTarget(dropKey, event)}
              onDragLeave={(event) => leaveCardTarget(dropKey, event)}
              onDrop={(event) => dropCardsOnFlag(flag, event)}
              onClick={(event) => applyFilterTarget(target, event)}
              onContextMenu={(event) =>
                openTreeReviewMenu(
                  event,
                  flagReviewTarget(
                    flag,
                    entry.label,
                    counts?.flags[entry.query.slice(5)],
                    busy,
                  ),
                )
              }
            />
          );
        });
      case "state":
        return visibleStates.map((entry) => {
          const value = stateFacetValue(entry.query);
          const state = rowState("state", value.key);
          const target = rowTarget("state", value);
          return (
            <FilterButton
              key={entry.query}
              label={`${entry.label}${countSuffix(counts?.states[entry.countKey])}`}
              query={entry.query}
              active={state === "included"}
              excluded={state === "excluded"}
              selectionTarget={target}
                            highlight={revealing}
              dot={entry.dot}
              onClick={(event) => applyFilterTarget(target, event)}
              onContextMenu={(event) =>
                openTreeReviewMenu(
                  event,
                  stateReviewTarget(
                    entry,
                    counts?.states[entry.countKey],
                    busy,
                  ),
                )
              }
            />
          );
        });
      case "decks":
        return renderDeckNodes(deckTree, 0);
      case "noteTypes":
        return visibleNoteTypes.map((noteType) => {
          const value = noteTypeFacetValue(noteType.name);
          const state = rowState("noteTypes", value.key);
          const target = rowTarget("noteTypes", value);
          return (
            <FilterButton
              key={noteType.key}
              label={`${noteType.name}${countSuffix(
                counts?.note_types[noteType.name],
              )}`}
              query={noteTypeSearch(noteType.name)}
              active={state === "included"}
              excluded={state === "excluded"}
              selectionTarget={target}
                            highlight={revealing}
              onClick={(event) => applyFilterTarget(target, event)}
              onContextMenu={(event) =>
                openTreeReviewMenu(
                  event,
                  noteTypeReviewTarget(
                    noteType.name,
                    counts?.note_types[noteType.name],
                    busy,
                  ),
                )
              }
            />
          );
        });
      case "tags": {
        const untagged = untaggedFacetValue();
        const untaggedState = rowState("tags", untagged.key);
        const untaggedTarget = rowTarget("tags", untagged);
        return (
          <>
            <div className={styles.tagNode} data-untagged-row="">
              <span className={styles.tagToggleSpacer} aria-hidden="true" />
              <FilterButton
                label="Untagged"
                query={UNTAGGED_QUERY}
                title="Cards whose note has no tags (-tag:*)"
                active={untaggedState === "included"}
                excluded={untaggedState === "excluded"}
                selectionTarget={untaggedTarget}
                                highlight={revealing && "untagged".includes(sidebarReveal)}
                nearToggle
                onClick={(event) => applyFilterTarget(untaggedTarget, event)}
                onContextMenu={(event) =>
                  openTreeReviewMenu(event, untaggedReviewTarget(busy))
                }
              />
            </div>
            <BrowserTagTree
              tree={tagTree}
              selection={sidebarSelection}
              collapsedPaths={collapsedTags}
              revealOpenPaths={revealOpenPaths}
              revealing={revealing}
              sidebarReveal={sidebarReveal}
              tagNames={tagNames}
              cardDrop={cardDrop}
              onToggle={handleTagToggle}
              onFilter={handleTagFilter}
              onContextMenu={handleTagContextMenu}
              onDragOver={handleTagDragOver}
              onDragLeave={handleTagDragLeave}
              onDrop={handleTagDrop}
            />
            {tags.length === 0 ? (
              <p className={styles.filterEmpty}>No tags yet.</p>
            ) : null}
          </>
        );
      }
    }
  }

  /** Sections that must open temporarily so a committed sidebar search is visible. */
  const revealOpenSections = useMemo(() => {
    const ids = new Set<BrowseSectionId>();
    if (!revealing) {
      return ids;
    }
    if (visibleSavedSearches.length > 0) {
      ids.add("saved");
    }
    if (visibleToday.length > 0) {
      ids.add("today");
    }
    if (visibleFlags.length > 0) {
      ids.add("flags");
    }
    if (visibleStates.length > 0) {
      ids.add("state");
    }
    if (visibleDecks.length > 0) {
      ids.add("decks");
    }
    if (visibleNoteTypes.length > 0) {
      ids.add("noteTypes");
    }
    if (
      visibleTags.length > 0 ||
      (sidebarReveal !== "" && "untagged".includes(sidebarReveal))
    ) {
      ids.add("tags");
    }
    return ids;
  }, [
    revealing,
    sidebarReveal,
    visibleDecks,
    visibleFlags,
    visibleNoteTypes,
    visibleSavedSearches,
    visibleStates,
    visibleTags,
    visibleToday,
  ]);

  const browseSections = useMemo(
    () => browseSectionEntries(sectionStack, sectionOrder, revealOpenSections),
    [sectionStack, sectionOrder, revealOpenSections],
  );
  const anySectionExpanded = browseSections.some((entry) => entry.expanded);
  const anySectionCollapsed = browseSections.some((entry) => !entry.expanded);

  function toggleSort(column: BrowseColumn) {
    if (column.id === "rsd") {
      if (appliedRsd === null) {
        return;
      }
      if (sort === "ascending_rsd") {
        setSort("descending_rsd");
        setDirection("desc");
      } else if (sort === "descending_rsd") {
        setSort(previousSortRef.current.sort);
        setDirection(previousSortRef.current.direction);
      } else {
        previousSortRef.current = { sort, direction };
        setSort("ascending_rsd");
        setDirection("asc");
      }
      setOffset(0);
      return;
    }
    if (!column.sort) {
      return;
    }
    if (sort === column.sort) {
      if (direction === "asc") {
        setDirection("desc");
      } else {
        setSort("none");
        setDirection("asc");
      }
    } else {
      setSort(column.sort);
      setDirection("asc");
    }
    setOffset(0);
  }

  function toggleMatchSort() {
    if (sort === "relevance") {
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSort("relevance");
      setDirection("asc");
    }
    setOffset(0);
  }

  /**
   * Keyboard browsing previews rows without remounting the editor on every key:
   * the swap waits for the selection to settle. Clicks and Enter are immediate.
   */
  function setEditorTarget(noteId: string | null, defer = false) {
    if (editorTimerRef.current) {
      clearTimeout(editorTimerRef.current);
      editorTimerRef.current = null;
    }
    if (!defer) {
      setEditorNoteId(noteId);
      setEditingNew(false);
      return;
    }
    editorTimerRef.current = setTimeout(() => {
      editorTimerRef.current = null;
      setEditorNoteId(noteId);
      setEditingNew(false);
    }, EDITOR_PREVIEW_DELAY_MS);
  }

  /**
   * Focus a row. A row outside the rendered window is revealed first; the
   * pending focus lands in a layout effect once React has mounted it.
   */
  function focusRow(cardId: string) {
    const element = rowRefs.current.get(cardId);
    if (element) {
      pendingFocusRef.current = null;
      element.focus({ preventScroll: true });
      return;
    }
    const index = (page?.items ?? []).findIndex(
      (row) => row.card_id === cardId,
    );
    if (index < 0) {
      return;
    }
    pendingFocusRef.current = cardId;
    rowWindow.scrollToRow(index, "nearest");
  }

  // Focus a row that `focusRow` had to reveal first.
  useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending === null) {
      return;
    }
    const element = rowRefs.current.get(pending);
    if (!element) {
      return;
    }
    pendingFocusRef.current = null;
    element.focus({ preventScroll: true });
  }, [page, rowWindow.start, rowWindow.end]);

  function selectRow(
    row: BrowserRowOut,
    mode: "single" | "toggle" | "range",
    options: { deferEditor?: boolean; focus?: boolean } = {},
  ) {
    if (matchSelection !== null) {
      matchRequestRef.current += 1;
      matchAbortRef.current?.abort();
      matchAbortRef.current = null;
      setMatchSelection(null);
    }
    setEditorTarget(row.note_id, options.deferEditor ?? false);
    setFocusedCardId(row.card_id);
    const items = page?.items ?? [];
    if (mode === "range") {
      const ids = rangeIds(
        items.map((item) => item.card_id),
        anchorRef.current,
        row.card_id,
      );
      if (ids !== null) {
        setSelected(ids);
        if (options.focus) {
          focusRow(row.card_id);
        }
        return;
      }
    }
    if (mode === "toggle") {
      setSelected((current) => toggleId(current, row.card_id));
    } else {
      setSelected([row.card_id]);
    }
    anchorRef.current = row.card_id;
    if (options.focus) {
      focusRow(row.card_id);
    }
  }

  function rowClick(event: ReactMouseEvent, row: BrowserRowOut) {
    const mode =
      event.shiftKey
        ? "range"
        : event.ctrlKey || event.metaKey
          ? "toggle"
          : "single";
    selectRow(row, mode, { focus: true });
  }

  /** Rows that fit in the table viewport, less one row of overlap. */
  function visiblePageStep(): number {
    const wrap = tableWrapRef.current;
    if (!wrap) {
      return 10;
    }
    return pageStep(
      wrap.clientHeight - tableMetrics.headerHeight,
      tableMetrics.rowHeight,
    );
  }

  function rowContextMenu(event: ReactMouseEvent, row: BrowserRowOut) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (matchSelection !== null) {
      // Keep the whole-match selection: bulk menu actions apply to every
      // matching row, while single-row items use this clicked row.
      setFocusedCardId(row.card_id);
      setEditorTarget(row.note_id);
      anchorRef.current = row.card_id;
    } else if (selectedSet.has(row.card_id)) {
      setFocusedCardId(row.card_id);
      setEditorTarget(row.note_id);
      anchorRef.current = row.card_id;
    } else {
      selectRow(row, "single");
    }
    setTreeReviewMenu(null);
    setRowMenu({ x: event.clientX, y: event.clientY, cardId: row.card_id });
  }

  function openRowMenuAtFocusedRow() {
    const items = page?.items ?? [];
    const focusedIndex = focusedCardId
      ? items.findIndex((item) => item.card_id === focusedCardId)
      : -1;
    const index = focusedIndex >= 0 ? focusedIndex : 0;
    const row = items[index];
    if (!row) {
      return;
    }
    setFocusedCardId(row.card_id);
    setTreeReviewMenu(null);
    const position = () => {
      const wrap = tableWrapRef.current;
      const rect = rowRefs.current.get(row.card_id)?.getBoundingClientRect();
      if (rect) {
        setRowMenu({
          x: rect.left + 24,
          y: rect.bottom,
          cardId: row.card_id,
        });
        return;
      }
      if (!wrap) {
        setRowMenu({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
          cardId: row.card_id,
        });
        return;
      }
      // The row is outside the window; anchor where it will sit once the
      // reveal has been applied.
      const wrapRect = wrap.getBoundingClientRect();
      setRowMenu({
        x: wrapRect.left + 24,
        y:
          wrapRect.top +
          tableMetrics.headerHeight +
          (index + 1) * tableMetrics.rowHeight -
          wrap.scrollTop,
        cardId: row.card_id,
      });
    };
    if (rowRefs.current.has(row.card_id)) {
      position();
      return;
    }
    rowWindow.scrollToRow(index, "nearest");
    ownerWindowOf(panelRef.current).requestAnimationFrame(position);
  }

  /** `action` is internal: the menu closed because one of its items ran. */
  function closeRowMenu(reason: RowMenuCloseReason | "action") {
    const cardId = rowMenu?.cardId ?? null;
    setRowMenu(null);
    if ((reason === "escape" || reason === "action") && cardId !== null) {
      window.requestAnimationFrame(() => focusRow(cardId));
    }
  }

  function openTreeReviewMenu(
    event: ReactMouseEvent<HTMLElement>,
    target: TreeReviewTarget,
  ) {
    event.preventDefault();
    event.stopPropagation();
    setRowMenu(null);
    treeReviewTriggerRef.current = event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX > 0 ? event.clientX : rect.left + 8;
    const y = event.clientY > 0 ? event.clientY : rect.bottom;
    setTreeReviewMenu({ x, y, target });
  }

  function closeTreeReviewMenu(reason?: ContextMenuCloseReason) {
    setTreeReviewMenu(null);
    if (reason === "escape") {
      const trigger = treeReviewTriggerRef.current;
      window.requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    }
  }

  function startTreeReview(mode: AdHocReviewMode) {
    if (treeReviewMenu === null) {
      return;
    }
    const request = adHocReviewRequest(
      mode,
      treeReviewMenu.target.label,
      treeReviewMenu.target.scope,
    );
    setTreeReviewMenu(null);
    startAdHocReview(request, (payload) => {
      events.emit("review.adHocRequested", payload);
    });
  }

  function handleTableKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement | null;
    if (event.altKey || event.nativeEvent.isComposing) {
      return;
    }
    if (
      target?.closest(
        "button, a, input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']",
      )
    ) {
      return;
    }
    const items = page?.items ?? [];
    if (items.length === 0) {
      return;
    }
    const ids = items.map((item) => item.card_id);
    // Fall back to the row the event came from, so a key press works even
    // before the focus state has settled (for example right after Tab).
    const activeId =
      focusedCardId ??
      target?.closest("tr[data-card-id]")?.getAttribute("data-card-id") ??
      null;
    const index = activeId ? ids.indexOf(activeId) : -1;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      matchRequestRef.current += 1;
      matchAbortRef.current?.abort();
      matchAbortRef.current = null;
      setMatchSelection(null);
      setSelected(ids);
      anchorRef.current = ids[0] ?? null;
      // Keep the DOM-focused row: selecting all must not move the caret.
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      matchRequestRef.current += 1;
      matchAbortRef.current?.abort();
      matchAbortRef.current = null;
      setMatchSelection(null);
      setSelected([]);
      anchorRef.current = null;
      return;
    }
    if (event.key === "Enter") {
      const row = index >= 0 ? items[index] : activeRow;
      if (row) {
        event.preventDefault();
        revealEditor(row);
      }
      return;
    }
    if (event.key === " ") {
      const row = index >= 0 ? items[index] : null;
      if (row) {
        event.preventDefault();
        selectRow(row, "toggle", { focus: true });
      }
      return;
    }
    if (event.key === "Delete") {
      if (selectedRows.length > 0 && !busy) {
        event.preventDefault();
        void requestDeleteNotes();
      }
      return;
    }
    if (
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    ) {
      event.preventDefault();
      openRowMenuAtFocusedRow();
      return;
    }

    const move = navigationTarget({
      key: event.key,
      shiftKey: event.shiftKey,
      controlKey: event.ctrlKey || event.metaKey,
      index,
      count: items.length,
      pageStep: visiblePageStep(),
    });
    if (move === null) {
      return;
    }
    event.preventDefault();
    const row = items[move.index];
    if (!row) {
      return;
    }
    if (move.mode === "focus") {
      setFocusedCardId(row.card_id);
      focusRow(row.card_id);
      return;
    }
    selectRow(row, move.mode === "extend" ? "range" : "single", {
      deferEditor: true,
      focus: true,
    });
  }

  useEffect(() => {
    if (focusedCardId === null) {
      return;
    }
    const index = (page?.items ?? []).findIndex(
      (row) => row.card_id === focusedCardId,
    );
    if (index >= 0) {
      rowWindow.scrollToRow(index, "nearest");
    }
    // Only a logical focus change scrolls; wheel-scrolling must not snap back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedCardId]);

  /**
   * Wheel-scrolling can unmount the focused row and drop DOM focus to the
   * body. Keep `focusedCardId` as the logical focus and give the scroll
   * container the caret so arrows continue from that row.
   */
  const previousWindowRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  useEffect(() => {
    const previous = previousWindowRef.current;
    previousWindowRef.current = {
      start: rowWindow.start,
      end: rowWindow.end,
    };
    const wrap = tableWrapRef.current;
    if (!wrap || focusedCardId === null || previous === null) {
      return;
    }
    const index = (page?.items ?? []).findIndex(
      (row) => row.card_id === focusedCardId,
    );
    if (index < 0) {
      return;
    }
    const wasInside = index >= previous.start && index < previous.end;
    const isInside = index >= rowWindow.start && index < rowWindow.end;
    if (!wasInside || isInside) {
      return;
    }
    const active = ownerWindowOf(wrap).document.activeElement;
    if (
      active === null ||
      active === wrap ||
      active.nodeName === "BODY" ||
      active === ownerWindowOf(wrap).document.documentElement
    ) {
      wrap.focus({ preventScroll: true });
    }
  }, [focusedCardId, page, rowWindow.start, rowWindow.end]);

  useEffect(() => {
    return () => {
      if (editorTimerRef.current) {
        clearTimeout(editorTimerRef.current);
        editorTimerRef.current = null;
      }
    };
  }, []);

  function toggleColumn(id: BrowseColumnKey) {
    const next = columns.includes(id)
      ? columns.filter((column) => column !== id)
      : [...columns, id];
    setColumns(next);
    saveVisibleColumns(next);
  }

  function setDueDisplay(next: DueDisplay) {
    setDueDisplayState(next);
    saveDueDisplay(next);
  }

  function setImportanceDisplay(next: ImportanceDisplay) {
    setImportanceDisplayState(next);
    saveImportanceDisplay(next);
  }

  function toggleField(name: string) {
    toggleColumn(fieldColumnId(name));
  }

  function resetColumns() {
    const next = [...DEFAULT_VISIBLE_COLUMNS];
    setColumns(next);
    saveVisibleColumns(next);
    setColumnWidths({});
    setPinnedColumn(null);
    savePinnedColumn(null);
  }

  function beginColumnResize(
    event: ReactPointerEvent<HTMLElement>,
    key: BrowseWidthKey,
  ) {
    event.preventDefault();
    event.stopPropagation();
    const header = event.currentTarget.parentElement;
    resizeRef.current = {
      key,
      startX: event.clientX,
      startWidth:
        header instanceof HTMLElement
          ? header.offsetWidth
          : resolvedWidths[key] ?? columnWidth(columnWidths, key),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setRowPreview(null);
  }

  function moveColumnResize(event: ReactPointerEvent<HTMLElement>) {
    const state = resizeRef.current;
    if (!state) {
      return;
    }
    const minimum = minWidthFor(state.key);
    const next = Math.max(
      minimum,
      clampColumnWidth(
        state.startWidth + event.clientX - state.startX,
        state.startWidth,
        state.key,
      ),
    );
    setColumnWidths((current) => ({ ...current, [state.key]: next }));
  }

  function endColumnResize(event: ReactPointerEvent<HTMLElement>) {
    if (!resizeRef.current) {
      return;
    }
    resizeRef.current = null;
    saveColumnWidths(columnWidthsRef.current);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyColumnResize(
    event: ReactKeyboardEvent<HTMLElement>,
    key: BrowseWidthKey,
  ) {
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      setColumnWidths((current) => resetColumnWidth(current, key));
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === "ArrowLeft" ? -16 : 16;
    const start = resolvedWidths[key] ?? columnWidth(columnWidths, key);
    const minimum = minWidthFor(key);
    setColumnWidths((current) => ({
      ...current,
      [key]: Math.max(
        minimum,
        clampColumnWidth(
          start + delta,
          DEFAULT_COLUMN_WIDTHS[key] ?? columnMinWidth(key),
          key,
        ),
      ),
    }));
  }

  function openColumnMenu(
    event: ReactMouseEvent<HTMLElement>,
    column: BrowseCellKey,
  ) {
    event.preventDefault();
    event.stopPropagation();
    columnMenuTriggerRef.current =
      event.currentTarget.matches("button")
        ? event.currentTarget
        : event.currentTarget.querySelector<HTMLElement>(
            "button, [tabindex]",
          ) ?? event.currentTarget;
    setColumnMenuTarget({
      anchor: event.currentTarget.getBoundingClientRect(),
      column,
    });
  }

  function openEmptyColumnMenu(event: ReactMouseEvent<HTMLElement>) {
    columnMenuTriggerRef.current = event.currentTarget;
    setColumnMenuTarget({
      anchor: event.currentTarget.getBoundingClientRect(),
      column: "sort_field",
    });
  }

  function closeColumnMenu() {
    setColumnMenuTarget(null);
    columnMenuTriggerRef.current?.focus();
  }

  function pinColumns(column: BrowseCellKey) {
    setPinnedColumn(column);
    savePinnedColumn(column);
    setColumnMenuTarget(null);
    columnMenuTriggerRef.current?.focus();
  }

  function unpinColumns() {
    setPinnedColumn(null);
    savePinnedColumn(null);
    setColumnMenuTarget(null);
    columnMenuTriggerRef.current?.focus();
  }

  function columnClasses(
    key: BrowseCellKey,
    numeric: boolean,
    header: boolean,
  ): string | undefined {
    const classes = [
      numeric ? styles.numeric : undefined,
      pinnedCells.has(key) ? styles.pinnedCell : undefined,
      header && pinnedCells.has(key) ? styles.pinnedHeader : undefined,
      lastPinnedCell === key ? styles.pinnedLast : undefined,
    ].filter(Boolean);
    return classes.length > 0 ? classes.join(" ") : undefined;
  }

  function pinnedStyle(
    key: BrowseCellKey,
  ): { left: number } | undefined {
    const left = pinnedOffsets.get(key);
    return left === undefined ? undefined : { left };
  }

  function saveSearch() {
    const name = saveName.trim();
    if (name === "") {
      return;
    }
    const next = addSavedSearch(
      savedSearches,
      name,
      effectiveGrammar,
      effectiveMeaning,
      appliedRsd,
    );
    setSavedSearches(next);
    saveSavedSearches(next);
    setSaveOpen(false);
    setSaveName("");
  }

  function removeSearch(name: string) {
    const next = removeSavedSearch(savedSearches, name);
    setSavedSearches(next);
    saveSavedSearches(next);
  }

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const pageSelectedRows = useMemo(
    () => (page?.items ?? []).filter((row) => selectedSet.has(row.card_id)),
    [page, selectedSet],
  );
  /** What actions operate on: the whole match set, or the page selection. */
  const selectedRows = matchSelection?.rows ?? pageSelectedRows;
  const selectionIdSet = useMemo(
    () => new Set(selectedRows.map((row) => row.card_id)),
    [selectedRows],
  );
  const selectedNoteIds = useMemo(
    () => [...new Set(selectedRows.map((row) => row.note_id))],
    [selectedRows],
  );
  const selectionDeck = useMemo(
    () => selectionDeckState(selectedRows.map((row) => row.deck_id)),
    [selectedRows],
  );
  // The editor, card info, and single-row actions stay page-scoped: a hidden
  // match-set row has no visible row to focus or preview.
  const activeRow = pageSelectedRows[0] ?? null;
  // The editor opens on the card row that selected it: the focused row when it
  // belongs to the open note, otherwise the first selected row of that note.
  const editorCardId = useMemo(() => {
    if (editingNew || editorNoteId === null) {
      return null;
    }
    const items = page?.items ?? [];
    const focused = focusedCardId
      ? items.find(
          (row) =>
            row.card_id === focusedCardId && row.note_id === editorNoteId,
        )
      : undefined;
    return (
      focused?.card_id ??
      pageSelectedRows.find((row) => row.note_id === editorNoteId)?.card_id ??
      null
    );
  }, [editingNew, editorNoteId, focusedCardId, page, pageSelectedRows]);

  // A new row re-seeds the card the floating window will open on.
  useEffect(() => {
    editorActiveCardRef.current = editorCardId;
  }, [editorCardId]);

  const handleActiveCardChange = useCallback((cardId: string | null) => {
    editorActiveCardRef.current = cardId;
  }, []);

  const allSelected =
    (page?.items.length ?? 0) > 0 &&
    (page?.items ?? []).every((row) => selectionIdSet.has(row.card_id));

  /** Exactly one row is a tab stop, so Tab never walks through the whole page. */
  const rovingCardId = useMemo(() => {
    const items = page?.items ?? [];
    if (items.length === 0) {
      return null;
    }
    if (
      focusedCardId !== null &&
      items.some((row) => row.card_id === focusedCardId)
    ) {
      return focusedCardId;
    }
    if (activeRow && items.some((row) => row.card_id === activeRow.card_id)) {
      return activeRow.card_id;
    }
    return items[0]?.card_id ?? null;
  }, [page, focusedCardId, activeRow]);

  /** Exactly one rendered row is a tab stop, even if the roving row scrolled away. */
  const renderedRoving = rovingIndexForWindow({
    rovingIndex:
      rovingCardId === null
        ? -1
        : (page?.items ?? []).findIndex(
            (row) => row.card_id === rovingCardId,
          ),
    start: rowWindow.start,
    end: rowWindow.end,
    count: tableRowCount,
  });

  const allowHistoryReschedule =
    schedulingTools.tools.reschedule && schedulingTools.scopes.selected;

  const rowMenuContext: RowMenuContext = useMemo(
    () => ({
      cardCount: selectedRows.length,
      noteCount: selectedNoteIds.length,
      allSuspended:
        selectedRows.length > 0 && selectedRows.every((row) => row.suspended),
      anySuspended: selectedRows.some((row) => row.suspended),
      allBuried:
        selectedRows.length > 0 && selectedRows.every((row) => row.buried),
      anyBuried: selectedRows.some((row) => row.buried),
      allMarked:
        selectedRows.length > 0 && selectedRows.every((row) => row.marked),
      commonFlag: commonFlag(selectedRows.map((row) => row.flag)),
      anyNonNew: selectedRows.some((row) => row.state !== 0),
      allowHistoryReschedule,
      busy,
    }),
    [selectedRows, selectedNoteIds, allowHistoryReschedule, busy],
  );

  const focusIndex = focusedCardId
    ? (page?.items ?? []).findIndex((row) => row.card_id === focusedCardId)
    : -1;
  const rowCount = page?.items.length ?? 0;

  const menuContext: BrowseMenuContext = useMemo(
    () => ({
      busy,
      canUndo: peekUndo(history) !== null,
      canRedo: peekRedo(history) !== null,
      undoLabel: peekUndo(history)?.label ?? null,
      redoLabel: peekRedo(history)?.label ?? null,
      rowCount,
      total: page?.total ?? 0,
      cardCount: selectedRows.length,
      noteCount: selectedNoteIds.length,
      allSelected,
      matchSet: matchSelection !== null,
      allSuspended: rowMenuContext.allSuspended,
      anySuspended: rowMenuContext.anySuspended,
      allBuried: rowMenuContext.allBuried,
      anyBuried: rowMenuContext.anyBuried,
      allMarked: rowMenuContext.allMarked,
      commonFlag: rowMenuContext.commonFlag,
      anyNonNew: rowMenuContext.anyNonNew,
      allowHistoryReschedule,
      hasQuery: effectiveGrammar !== "" || effectiveMeaning.trim() !== "",
      hasWorkingQuery:
        keywordQuery.trim() !== "" || meaningQuery.trim() !== "",
      liveSearch,
      matchCase,
      pinnedSearchActive: pinActive,
      rsdDate: appliedRsd?.targetDate ?? null,
      semanticActive,
      semanticAvailable: retrieval?.available === true,
      semanticIndexed: retrieval?.indexed ?? 0,
      semanticTotal: retrieval?.total ?? 0,
      indexing,
      filtersVisible,
      anySectionExpanded,
      anySectionCollapsed,
      editorOpen: editorPane.open,
      editorDock: editorPane.dock,
      editorNoteId,
      sort,
      direction,
      columns,
      savedSearches,
      importanceLabels,
      retentionOptions,
      activeImportance: activeRow?.importance_tier ?? null,
      activeImportanceSource: activeRow?.importance_source ?? null,
      activeRetention,
      hasFocusRow: focusIndex >= 0,
      focusAtStart: focusIndex <= 0,
      focusAtEnd: focusIndex < 0 || focusIndex >= rowCount - 1,
    }),
    [
      activeRetention,
      activeRow,
      allSelected,
      allowHistoryReschedule,
      anySectionCollapsed,
      anySectionExpanded,
      busy,
      columns,
      direction,
      editorNoteId,
      editorPane.dock,
      editorPane.open,
      filtersVisible,
      focusIndex,
      history,
      indexing,
      liveSearch,
      matchCase,
      matchSelection,
      page?.total,
      importanceLabels,
      effectiveGrammar,
      effectiveMeaning,
      retentionOptions,
      retrieval,
      rowCount,
      rowMenuContext,
      savedSearches,
      selectedNoteIds.length,
      selectedRows.length,
      pinActive,
      semanticActive,
      sort,
    ],
  );

  useEffect(() => {
    setBrowseSelection(selectedNoteIds);
    events.emit("browse.selectionChanged", { noteIds: selectedNoteIds });
  }, [events, selectedNoteIds]);

  async function runCardAction(
    action: "suspend" | "unsuspend" | "bury" | "unbury",
  ) {
    if (selectedRows.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runBounded(selectedRows, async (row) => {
        if (action === "suspend") {
          await client.suspendCard(row.card_id);
        } else if (action === "unsuspend") {
          await client.unsuspendCard(row.card_id);
        } else if (action === "bury") {
          await client.buryCard(row.card_id);
        } else {
          await client.unburyCard(row.card_id);
        }
      });
      showMessage(
        `${selectedRows.length} card${selectedRows.length === 1 ? "" : "s"} updated.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the cards.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function applyFlag(flag: number) {
    if (selectedRows.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // One bulk request per 500 cards instead of one request per card.
      const cardIds = selectedRows.map((row) => row.card_id);
      for (let start = 0; start < cardIds.length; start += 500) {
        await client.setCardFlags({
          card_ids: cardIds.slice(start, start + 500),
          flag,
        });
      }
      showMessage(
        `Flag set on ${selectedRows.length} card${selectedRows.length === 1 ? "" : "s"}.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not set the flag.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function resetSelectedCards() {
    if (selectedRows.length === 0) {
      return;
    }
    const count = selectedRows.length;
    if (
      !ownerWindowOf(panelRef.current).confirm(
        `Reset ${count} card${count === 1 ? "" : "s"}? Their scheduling progress is cleared.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runBounded(selectedRows, (row) => client.resetCard(row.card_id));
      showMessage(`${count} card${count === 1 ? "" : "s"} reset.`);
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not reset the cards.",
      );
    } finally {
      setBusy(false);
    }
  }

  function openRescheduleDialog() {
    if (selectedRows.length === 0) {
      return;
    }
    setRescheduleCards(
      selectedRows.map((row) => ({
        cardId: row.card_id,
        state: row.state,
        dueDay: row.due_day,
        daysUntilDue: row.days_until_due,
        importanceTier: row.importance_tier,
      })),
    );
  }

  async function applyReschedule(changes: RescheduleChange[]) {
    if (changes.length === 0) {
      showMessage("New cards cannot be rescheduled.");
      return;
    }
    const skipped = selectedRows.filter((row) => row.state === 0).length;
    setBusy(true);
    setError(null);
    try {
      let postponed = 0;
      let advanced = 0;
      let unchanged = 0;
      for (const change of changes) {
        const result = await client.rescheduleCard(
          change.cardId,
          change.body,
        );
        if (result.outcome === "postponed") {
          postponed += 1;
        } else if (result.outcome === "advanced") {
          advanced += 1;
        } else {
          unchanged += 1;
        }
      }
      const parts = [
        postponed > 0 ? `${postponed} postponed` : "",
        advanced > 0 ? `${advanced} advanced` : "",
        unchanged > 0 ? `${unchanged} unchanged` : "",
      ].filter(Boolean);
      const skippedText =
        skipped > 0
          ? ` ${skipped} new card${skipped === 1 ? "" : "s"} skipped.`
          : "";
      showMessage(
        `Rescheduled ${changes.length} card${changes.length === 1 ? "" : "s"}: ${parts.join(", ")}.${skippedText}`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not reschedule the cards.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function applyHistoryReschedule() {
    const cardIds = (rescheduleCards ?? []).map((card) => card.cardId);
    if (cardIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let postponed = 0;
      let advanced = 0;
      let unchanged = 0;
      let skipped = 0;
      let failed = 0;
      for (let start = 0; start < cardIds.length; start += 500) {
        const result = await client.rescheduleCardsFromHistory(
          cardIds.slice(start, start + 500),
        );
        postponed += result.postponed;
        advanced += result.advanced;
        unchanged += result.unchanged;
        skipped += result.skipped;
        failed += result.failed;
      }
      const parts = [
        postponed > 0 ? `${postponed} postponed` : "",
        advanced > 0 ? `${advanced} advanced` : "",
        unchanged > 0 ? `${unchanged} unchanged` : "",
        skipped > 0 ? `${skipped} skipped` : "",
        failed > 0 ? `${failed} failed` : "",
      ].filter(Boolean);
      showMessage(
        `History reschedule: ${parts.length > 0 ? parts.join(", ") : "nothing to change"}.`,
      );
      if (failed > 0) {
        setError(
          `${failed} card${failed === 1 ? "" : "s"} could not be rescheduled.`,
        );
      }
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not reschedule the selected cards.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleSelectedMarked() {
    if (selectedNoteIds.length === 0) {
      return;
    }
    const marked = !rowMenuContext.allMarked;
    setBusy(true);
    setError(null);
    try {
      await runBounded(selectedNoteIds, (noteId) =>
        client.setNoteMarked(noteId, { marked }),
      );
      showMessage(
        `${marked ? "Marked" : "Unmarked"} ${selectedNoteIds.length} note${
          selectedNoteIds.length === 1 ? "" : "s"
        }.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not mark the notes.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function copySelectedNote() {
    if (selectedNoteIds.length !== 1) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const note = await client.getNote(selectedNoteIds[0]!);
      await client.createNote({
        note_type: note.note_type,
        deck_id: note.deck_id,
        fields: { ...note.fields },
        options: note.options.map((option) => ({
          option_id: option.option_id,
          text: option.text,
          is_correct: option.is_correct,
        })),
        tags: [...note.tags],
        importance_tier: note.importance_tier,
        retention_override: note.retention_override,
      });
      showMessage("Note copied.");
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not copy the note.",
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * The notes the table is currently showing. A semantic search resolves to a
   * note set; the assistant and bulk paths must receive that set as ids rather
   * than re-parsing the description as grammar.
   */
  function currentResultNoteIds(): string[] {
    if (selectedNoteIds.length > 0) {
      return selectedNoteIds;
    }
    if (!semanticActive) {
      return [];
    }
    return semanticCacheRef.current?.noteIds ?? [];
  }

  function requestAssistant() {
    const hasSelection = selectedNoteIds.length > 0;
    const resultIds = currentResultNoteIds();
    const selectedContextIds =
      matchSelection === null
        ? selectedNoteIds
        : selectedNoteIds.slice(0, MAX_CONTEXT_NOTES);
    const contextIds = hasSelection
      ? selectedContextIds
      : resultIds.slice(0, MAX_CONTEXT_NOTES);
    const contextQuery = effectiveGrammar;
    const meaningLabel = semanticActive
      ? `Semantic search: "${effectiveMeaning}"`
      : "";
    const truncated = hasSelection
      ? contextIds.length < selectedNoteIds.length
      : contextIds.length < resultIds.length;
    const searchLabel = hasSelection
      ? `${selectedNoteIds.length} selected card${
          selectedNoteIds.length === 1 ? "" : "s"
        }`
      : meaningLabel
        ? `${meaningLabel}${truncated ? ` (first ${contextIds.length} notes)` : ""}`
        : contextQuery
          ? `Filter: ${contextQuery}`
          : "Browse";
    const scopeText = meaningLabel
      ? `${meaningLabel}${contextQuery ? ` within "${contextQuery}"` : ""}`
      : `the Browse filter "${contextQuery}"`;
    events.emit("assistant.openRequested", {
      prompt: hasSelection
        ? `I selected ${selectedNoteIds.length} card${
            selectedNoteIds.length === 1 ? "" : "s"
          }${
            contextQuery ? ` with the search "${contextQuery}"` : ""
          }. Explain the key ideas, point out gaps or duplicates, and suggest clearer wording or tags where useful.`
        : `I'm looking at ${scopeText}. Review the matching notes, suggest tags, and point out gaps or duplicates.`,
      context: {
        kind: "browse_selection",
        noteIds: contextIds,
        query: contextQuery,
        label: searchLabel,
      },
    });
  }

  function requestRelated() {
    events.emit("retrieval.relatedRequested", {
      noteId: selectedNoteIds[0] ?? null,
    });
  }

  function requestBulk() {
    const ids = currentResultNoteIds();
    events.emit("assistant.bulkRequested", {
      noteIds: ids,
      query: ids.length > 0 ? "" : effectiveGrammar,
    });
  }

  /**
   * Opens a sessionless ad-hoc review of the current selection. A match set
   * sends its grammar (and RSD condition) so a 5,000-row selection stays out of
   * the URL; a page selection sends the card ids.
   */
  function requestAdHoc(mode: AdHocReviewMode) {
    if (busy || selectedRows.length === 0) {
      return;
    }
    const cardIds = [...new Set(selectedRows.map((row) => row.card_id))];
    const matchSet = matchSelection !== null;
    const useQuery = matchSet && effectiveGrammar !== "";
    const rsd = appliedRsd === null ? null : rsdToScope(appliedRsd);
    const request = adHocReviewRequest(
      mode,
      matchSet
        ? `All ${selectedRows.length} matching card${selectedRows.length === 1 ? "" : "s"}`
        : `${cardIds.length} selected card${cardIds.length === 1 ? "" : "s"}`,
      useQuery ? adHocQueryScope(effectiveGrammar, rsd) : adHocCardScope(cardIds, rsd),
    );
    startAdHocReview(request, (payload) => {
      events.emit("review.adHocRequested", payload);
    });
  }

  function setFiltersVisiblePersisted(next: boolean) {
    setFiltersVisible(next);
    saveFiltersVisible(next);
  }

  function focusSearchBox() {
    searchInputRef.current?.focus();
  }

  function focusFilterBox() {
    setFiltersVisiblePersisted(true);
    window.requestAnimationFrame(() => sidebarFilterRef.current?.focus());
  }

  function focusCardList() {
    const id = rovingCardId ?? page?.items[0]?.card_id ?? null;
    if (id === null) {
      return;
    }
    setFocusedCardId(id);
    window.requestAnimationFrame(() => focusRow(id));
  }

  function setSelectionForPage(mode: "all" | "none" | "invert") {
    if (matchSelection !== null) {
      if (mode === "invert") {
        return;
      }
      matchRequestRef.current += 1;
      matchAbortRef.current?.abort();
      matchAbortRef.current = null;
      setMatchSelection(null);
    }
    const items = page?.items ?? [];
    if (items.length === 0) {
      return;
    }
    if (mode === "none") {
      setSelected([]);
      anchorRef.current = null;
      return;
    }
    if (mode === "all") {
      const ids = items.map((row) => row.card_id);
      setSelected(ids);
      anchorRef.current = ids[0] ?? null;
      return;
    }
    const next = items
      .map((row) => row.card_id)
      .filter((id) => !selected.includes(id));
    setSelected(next);
    anchorRef.current = next[0] ?? null;
  }

  function goToRow(kind: "first" | "prev" | "next" | "last") {
    const items = page?.items ?? [];
    if (items.length === 0) {
      return;
    }
    const index = focusedCardId
      ? items.findIndex((row) => row.card_id === focusedCardId)
      : -1;
    let target: number;
    if (kind === "first") {
      target = 0;
    } else if (kind === "last") {
      target = items.length - 1;
    } else if (index < 0) {
      target = 0;
    } else {
      target = Math.min(
        items.length - 1,
        Math.max(0, index + (kind === "next" ? 1 : -1)),
      );
    }
    const row = items[target];
    if (row) {
      selectRow(row, "single", { deferEditor: true, focus: true });
    }
  }

  function toggleSuspendAction() {
    void runCardAction(rowMenuContext.allSuspended ? "unsuspend" : "suspend");
  }

  function toggleBuryAction() {
    void runCardAction(rowMenuContext.allBuried ? "unbury" : "bury");
  }

  async function setImportanceForSelection(
    scope: "note" | "card",
    tier: ImportanceTier | null,
  ) {
    if (selectedRows.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (scope === "note") {
        const noteIds = selectedNoteIds;
        for (let start = 0; start < noteIds.length; start += 500) {
          await client.bulkSetNoteImportance({
            note_ids: noteIds.slice(start, start + 500),
            tier,
          });
        }
        showMessage(
          tier === null
            ? `Note importance cleared on ${noteIds.length} note${
                noteIds.length === 1 ? "" : "s"
              }; cards fall back to the c default.`
            : `Note importance set to ${tier.toUpperCase()}; all sibling cards inherit it.`,
        );
      } else {
        const cardIds = [...new Set(selectedRows.map((row) => row.card_id))];
        for (let start = 0; start < cardIds.length; start += 500) {
          await client.bulkSetCardImportance({
            card_ids: cardIds.slice(start, start + 500),
            tier,
          });
        }
        showMessage(
          tier === null
            ? `Card importance overrides cleared on ${cardIds.length} selected card${
                cardIds.length === 1 ? "" : "s"
              }; they inherit the note tier.`
            : `Card importance set to ${tier.toUpperCase()} on ${cardIds.length} selected card${
                cardIds.length === 1 ? "" : "s"
              }.`,
        );
      }
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not set the importance.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function setRetentionForSelection(retention: number | null) {
    if (pageSelectedRows.length !== 1) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.setCardRetention(pageSelectedRows[0]!.card_id, { retention });
      setActiveRetention(retention);
      showMessage(
        retention === null
          ? "Retention follows the deck and preset."
          : `Retention set to ${Math.round(retention * 100)}%.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not set the retention.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function setNoteState(action: "suspend" | "unsuspend" | "bury") {
    if (selectedNoteIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runBounded(selectedNoteIds, async (noteId) => {
        if (action === "suspend") {
          await client.suspendNote(noteId);
        } else if (action === "unsuspend") {
          await client.unsuspendNote(noteId);
        } else {
          await client.buryNote(noteId);
        }
      });
      showMessage(
        `${selectedNoteIds.length} note${selectedNoteIds.length === 1 ? "" : "s"} updated.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the notes.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function changeDeck(deckId: string) {
    if (selectedNoteIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (let start = 0; start < selectedNoteIds.length; start += 500) {
        await client.moveNotesToDeck({
          note_ids: selectedNoteIds.slice(start, start + 500),
          deck_id: deckId,
        });
      }
      setDeckPickerOpen(false);
      setDeckPickerInitialId(null);
      showMessage(
        `Moved ${selectedNoteIds.length} note${selectedNoteIds.length === 1 ? "" : "s"}.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not move the notes.",
      );
    } finally {
      setBusy(false);
    }
  }

  function closeDeckPicker() {
    setDeckPickerOpen(false);
    setDeckPickerInitialId(null);
  }

  function openNewDeckFromPicker() {
    setDeckPickerOpen(false);
    setDeckPickerInitialId(null);
    setNewDeckOpen(true);
  }

  function handleNewDeckCreated(deckId: string, updatedDecks: DeckOut[]) {
    setDecks(updatedDecks);
    setNewDeckOpen(false);
    setDeckPickerInitialId(deckId);
    setDeckPickerOpen(true);
  }

  function closeNewDeckFromPicker() {
    setNewDeckOpen(false);
    setDeckPickerInitialId(null);
    setDeckPickerOpen(true);
  }

  async function addTagsToSelection(tags: string[]) {
    if (selectedNoteIds.length === 0 || tags.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (let start = 0; start < selectedNoteIds.length; start += 500) {
        await client.addTagsToNotes({
          note_ids: selectedNoteIds.slice(start, start + 500),
          tags,
        });
      }
      setTagsDialog(null);
      showMessage(
        `Added ${tags.length} tag${tags.length === 1 ? "" : "s"} to ${selectedNoteIds.length} note${
          selectedNoteIds.length === 1 ? "" : "s"
        }.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not add the tags.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeTagsFromSelection(tags: string[]) {
    if (selectedNoteIds.length === 0 || tags.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (let start = 0; start < selectedNoteIds.length; start += 500) {
        await client.removeTagsFromNotes({
          items: selectedNoteIds
            .slice(start, start + 500)
            .map((noteId) => ({ note_id: noteId, tags })),
        });
      }
      setTagsDialog(null);
      showMessage(
        `Removed ${tags.length} tag${tags.length === 1 ? "" : "s"} from ${selectedNoteIds.length} note${
          selectedNoteIds.length === 1 ? "" : "s"
        }.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not remove the tags.",
      );
    } finally {
      setBusy(false);
    }
  }

  function prepareMenu() {
    void client
      .listImportanceLabels()
      .then((labels) => {
        if (labels.length > 0) {
          setImportanceLabels(labels);
        }
      })
      .catch(() => undefined);
    void client
      .getSettings()
      .then((settings) => {
        if (settings.retention_options.length > 0) {
          setRetentionOptions(settings.retention_options);
        }
      })
      .catch(() => undefined);
    if (pageSelectedRows.length === 1) {
      const cardId = pageSelectedRows[0]!.card_id;
      void client
        .getCardRetention(cardId)
        .then((result) => {
          setActiveRetention(result.source === "card" ? result.retention : null);
        })
        .catch(() => setActiveRetention(null));
    } else {
      setActiveRetention(null);
    }
  }

  function handleMenuAction(id: BrowseMenuActionId) {
    if (id.startsWith("flag:")) {
      void applyFlag(Number(id.slice("flag:".length)));
      return;
    }
    if (id === "importance:note:clear") {
      void setImportanceForSelection("note", null);
      return;
    }
    if (id === "importance:card:clear") {
      void setImportanceForSelection("card", null);
      return;
    }
    if (
      id.startsWith("importance:note:") ||
      id.startsWith("importance:card:")
    ) {
      const scope: "note" | "card" = id.startsWith("importance:note:")
        ? "note"
        : "card";
      const prefix =
        scope === "note" ? "importance:note:" : "importance:card:";
      const tier = id.slice(prefix.length);
      if (tier === "a" || tier === "b" || tier === "c") {
        void setImportanceForSelection(scope, tier);
      }
      return;
    }
    if (id.startsWith("retention:")) {
      const value = id.slice("retention:".length);
      void setRetentionForSelection(value === "inherit" ? null : Number(value));
      return;
    }
    if (id.startsWith("column:")) {
      toggleColumn(id.slice("column:".length) as BrowseColumnId);
      return;
    }
    if (id.startsWith("sort:")) {
      const key = id.slice("sort:".length);
      if (key === "relevance") {
        setSort("relevance");
        setDirection("asc");
        setOffset(0);
        return;
      }
      if (key === "ascending_rsd" || key === "descending_rsd") {
        if (appliedRsd === null) {
          return;
        }
        if (!rsdSortActive) {
          previousSortRef.current = { sort, direction };
        }
        const rsdSort: BrowserSort =
          key === "descending_rsd" ? "descending_rsd" : "ascending_rsd";
        setSort(rsdSort);
        setDirection(key === "descending_rsd" ? "desc" : "asc");
        setOffset(0);
        return;
      }
      const column = BROWSE_COLUMNS.find((candidate) => candidate.sort === key);
      if (column) {
        toggleSort(column);
      }
      return;
    }
    if (id.startsWith("saved:")) {
      const name = id.slice("saved:".length);
      const search = savedSearches.find((candidate) => candidate.name === name);
      if (search) {
        applySavedSearch(search);
      }
      return;
    }

    switch (id) {
      case "undo":
        undoLast();
        return;
      case "redo":
        redoLast();
        return;
      case "select-all":
        setSelectionForPage("all");
        return;
      case "select-matching":
        void selectAllMatching();
        return;
      case "select-none":
        setSelectionForPage("none");
        return;
      case "invert-selection":
        setSelectionForPage("invert");
        return;
      case "close-pane":
        events.emit("pane.closeRequested", { panelId: instance.id });
        return;
      case "filters-toggle":
        setFiltersVisiblePersisted(!filtersVisible);
        return;
      case "collapse-sections":
        collapseAllSidebarSections();
        return;
      case "expand-sections":
        expandAllSidebarSections();
        return;
      case "live-toggle":
        toggleLiveSearch();
        return;
      case "match-case-toggle":
        toggleMatchCase();
        return;
      case "filter-pin":
        if (pinActive) {
          unpinSearch();
        } else {
          pinCurrentSearch();
        }
        return;
      case "semantic-focus":
        focusMeaningSearch();
        return;
      case "semantic-index":
        semanticIndex.openDialog();
        return;
      case "search-save":
        setSaveOpen(true);
        return;
      case "search-clear":
        applySearchState("", "");
        return;
      case "search-focus":
      case "go-find":
        focusSearchBox();
        return;
      case "go-filter":
        focusFilterBox();
        return;
      case "go-card-list":
        focusCardList();
        return;
      case "go-first":
        goToRow("first");
        return;
      case "go-prev":
        goToRow("prev");
        return;
      case "go-next":
        goToRow("next");
        return;
      case "go-last":
        goToRow("last");
        return;
      case "go-quick-search":
        events.emit("quickSearch.requested", { focusSearch: true });
        return;
      case "sort-reverse":
        setDirection(direction === "asc" ? "desc" : "asc");
        return;
      case "editor-bottom":
        // Choosing a layout asks to see the editor.
        editorOpenTouchedRef.current = true;
        updateEditorPane({ dock: "bottom", open: true });
        return;
      case "editor-right":
        editorOpenTouchedRef.current = true;
        updateEditorPane({ dock: "right", open: true });
        return;
      case "editor-toggle":
        setEditorOpen(!editorPane.open, { persist: true });
        return;
      case "editor-window":
        openEditorWindow();
        return;
      case "editor-detach":
        if (editorNoteId !== null) {
          events.emit("editor.detachRequested", { noteId: editorNoteId });
        }
        return;
      case "note-add":
        events.emit("note.addRequested", {
          deckId: activeRow?.deck_id ?? null,
        });
        return;
      case "note-edit":
        revealEditor();
        return;
      case "note-edit-panel":
        if (selectedNoteIds.length === 1) {
          events.emit("note.editRequested", { noteId: selectedNoteIds[0]! });
        }
        return;
      case "note-copy":
        void copySelectedNote();
        return;
      case "tags-add":
        setTagsDialog("add");
        return;
      case "tags-remove":
        setTagsDialog("remove");
        return;
      case "mark-toggle":
        void toggleSelectedMarked();
        return;
      case "note-suspend":
        void setNoteState("suspend");
        return;
      case "note-unsuspend":
        void setNoteState("unsuspend");
        return;
      case "note-bury":
        void setNoteState("bury");
        return;
      case "note-type-change":
        void openNoteTypeChange(selectedRows);
        return;
      case "find-duplicates":
        setFindDuplicatesOpen(true);
        return;
      case "note-types-open":
        events.emit("pane.openRequested", { type: "note-types" });
        return;
      case "export-notes-table":
        exportSelection("notes");
        return;
      case "export-cards-table":
        exportSelection("cards");
        return;
      case "notes-delete":
        void requestDeleteNotes();
        return;
      case "review-set":
        requestAdHoc("standard");
        return;
      case "review-set-forced":
        requestAdHoc("forced");
        return;
      case "review-set-cram":
        requestAdHoc("cram");
        return;
      case "deck-change":
        setDeckPickerInitialId(null);
        setDeckPickerOpen(true);
        return;
      case "reschedule":
        openRescheduleDialog();
        return;
      case "reschedule-history":
        openRescheduleDialog();
        return;
      case "reset-cards":
        void resetSelectedCards();
        return;
      case "suspend-toggle":
        toggleSuspendAction();
        return;
      case "bury-toggle":
        toggleBuryAction();
        return;
      case "card-info":
        if (pageSelectedRows.length === 1) {
          setCardInfo(pageSelectedRows[0]!);
        }
        return;
      case "assistant-ask":
        requestAssistant();
        return;
      case "assistant-bulk":
        requestBulk();
        return;
      case "assistant-related":
        requestRelated();
        return;
      case "assistant-open":
        events.emit("assistant.openRequested", { prompt: "", context: null });
        return;
      case "assistant-inbox":
        events.emit("assistant.inboxRequested", { batchId: null });
        return;
      case "help-guide":
        void platform.openExternal(helpUrl("browse"));
        return;
      case "help-shortcuts":
        setShortcutsOpen(true);
        return;
      case "help-command-palette":
        events.emit("palette.openRequested", {});
        return;
      default:
        return;
    }
  }

  async function copyIdentifier(value: string, label: string) {
    try {
      await ownerWindowOf(panelRef.current).navigator.clipboard.writeText(
        value,
      );
      showMessage(`${label} copied.`);
    } catch {
      setError(`Could not copy the ${label.toLowerCase()}.`);
    }
  }

  async function openNoteTypeChange(rows: BrowserRowOut[]) {
    const byNote = new Map<string, BrowserRowOut>();
    for (const row of rows) {
      if (!byNote.has(row.note_id)) {
        byNote.set(row.note_id, row);
      }
    }
    const noteRows = [...byNote.values()];
    if (noteRows.length === 0) {
      return;
    }
    let types = noteTypes;
    const known = new Set(types.map((type) => type.key));
    if (noteRows.some((row) => !known.has(row.note_type))) {
      try {
        types = await client.listNoteTypes();
        setNoteTypes(types);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load the note types.",
        );
        return;
      }
    }
    setNoteTypeError(null);
    setNoteTypeDialog({ rows: noteRows, noteTypes: types });
  }

  async function applyNoteTypeChange(target: NoteTypeOut) {
    const current = noteTypeDialog;
    if (!current || busy) {
      return;
    }
    setBusy(true);
    setNoteTypeError(null);
    try {
      await runBounded(current.rows, (row) =>
        client.updateNote(row.note_id, { note_type: target.key }),
      );
      setNoteTypeDialog(null);
      setSelected([]);
      setFocusedCardId(null);
      setEditorNoteId(null);
      setEditingNew(false);
      setEditorReloadToken((value) => value + 1);
      showMessage(
        `Note type changed to ${target.name} on ${current.rows.length} note${
          current.rows.length === 1 ? "" : "s"
        }.`,
      );
      events.emit("cards.changed", {});
      events.emit("noteTypes.changed", {});
    } catch (caught) {
      setNoteTypeError(
        caught instanceof Error
          ? caught.message
          : "Could not change the note type.",
      );
      // Some notes may have changed before the failure; refresh both surfaces.
      events.emit("cards.changed", {});
      events.emit("noteTypes.changed", {});
    } finally {
      setBusy(false);
    }
  }

  function handleRowMenuAction(id: RowMenuActionId, _view: RowMenuView) {
    if (id.startsWith("flag-")) {
      closeRowMenu("action");
      void applyFlag(Number(id.slice("flag-".length)));
      return;
    }
    const menuRow =
      (page?.items ?? []).find((row) => row.card_id === rowMenu?.cardId) ??
      activeRow;
    closeRowMenu("action");
    switch (id) {
      case "review":
        requestAdHoc("standard");
        return;
      case "review-forced":
        requestAdHoc("forced");
        return;
      case "review-cram":
        requestAdHoc("cram");
        return;
      case "edit":
        if (menuRow) {
          revealEditor(menuRow);
        }
        return;
      case "edit-notes":
        if (menuRow) {
          events.emit("note.editRequested", { noteId: menuRow.note_id });
        }
        return;
      case "change-note-type":
        void openNoteTypeChange(
          selectedRows.length > 0
            ? selectedRows
            : menuRow
              ? [menuRow]
              : [],
        );
        return;
      case "suspend":
      case "unsuspend":
      case "bury":
      case "unbury":
        void runCardAction(id);
        return;
      case "reset":
        void resetSelectedCards();
        return;
      case "reschedule":
        openRescheduleDialog();
        return;
      case "reschedule-history":
        openRescheduleDialog();
        return;
      case "info":
        if (menuRow) {
          setCardInfo(menuRow);
        }
        return;
      case "copy-guid":
        if (menuRow) {
          void copyIdentifier(menuRow.guid, "Note GUID");
        }
        return;
      case "copy-card-id":
        if (menuRow) {
          void copyIdentifier(menuRow.card_id, "Card ID");
        }
        return;
      case "mark":
        void toggleSelectedMarked();
        return;
      case "copy":
        void copySelectedNote();
        return;
      case "export-notes-table":
        exportSelection("notes");
        return;
      case "export-cards-table":
        exportSelection("cards");
        return;
      case "related":
        requestRelated();
        return;
      case "assistant":
        requestAssistant();
        return;
      case "delete":
        void requestDeleteNotes();
        return;
      case "back":
      case "flags":
      case "export":
        return;
      default:
        return;
    }
  }

  function startCardDrag(
    event: ReactDragEvent<HTMLTableRowElement>,
    row: BrowserRowOut,
  ) {
    // A modifier-click is a selection gesture; never let it become a drag.
    if (busy || event.ctrlKey || event.metaKey || event.shiftKey) {
      event.preventDefault();
      return;
    }
    // A row inside the selection drags the whole selection, including a
    // whole-match set resolved across pages; an unselected row drags alone.
    const payload = dragPayloadForRow(row, selectedRows);
    cardDragRef.current = payload;
    // Freeze the window: the source row must stay mounted for the gesture.
    setDragging(true);
    event.dataTransfer.effectAllowed = "copyMove";
    writeCardDrag(event.dataTransfer, payload);
  }

  function endCardDrag() {
    cardDragRef.current = null;
    setCardDrop(null);
    setDragging(false);
    rowWindow.syncScrollTop();
  }

  function dragOverCardTarget(
    key: string,
    event: ReactDragEvent<HTMLElement>,
  ) {
    if (cardDragRef.current === null || busy || !isCardDrag(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = key.startsWith("deck:") ? "move" : "copy";
    setCardDrop((current) => (current === key ? current : key));
  }

  function leaveCardTarget(
    key: string,
    event: ReactDragEvent<HTMLElement>,
  ) {
    const next = event.relatedTarget as Node | null;
    if (next !== null && event.currentTarget.contains(next)) {
      return;
    }
    setCardDrop((current) => (current === key ? null : current));
  }

  function droppedCards(
    event: ReactDragEvent<HTMLElement>,
  ): CardDragPayload | null {
    const payload = readCardDrag(event.dataTransfer) ?? cardDragRef.current;
    if (payload === null) {
      return null;
    }
    event.preventDefault();
    event.stopPropagation();
    endCardDrag();
    return payload;
  }

  function queueDrop(request: PendingDrop) {
    const settings = loadDragConfirmSettings();
    if (shouldConfirmDrag(request.kind, request.cardCount, settings)) {
      setPendingDrop(request);
      return;
    }
    void request.run();
  }

  async function executeBulk(
    work: () => Promise<{ text: string; action: DragAction | null }>,
  ) {
    setBusy(true);
    setError(null);
    showMessage(null);
    try {
      const { text, action } = await work();
      showMessage(text, action === null ? null : "undo");
      if (action !== null) {
        setHistory((current) => recordDragAction(current, action));
      }
      setSelected([]);
      anchorRef.current = null;
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the cards.",
      );
      setSelected([]);
      anchorRef.current = null;
      reload();
    } finally {
      setBusy(false);
    }
  }

  async function performInverse(action: DragAction) {
    for (const request of inverseRequests(action)) {
      if (request.kind === "flag") {
        await client.restoreCardFlags(request.body);
      } else if (request.kind === "deck") {
        await client.restoreNotesDeck(request.body);
      } else {
        await client.removeTagsFromNotes(request.body);
      }
    }
  }

  async function performForward(
    action: DragAction,
  ): Promise<DragAction | null> {
    const requests = forwardRequests(action);
    if (action.kind === "flag") {
      const changes: CardBulkFlagOut["changes"] = [];
      for (const request of requests) {
        if (request.kind !== "flag") {
          continue;
        }
        changes.push(...(await client.setCardFlags(request.body)).changes);
      }
      return flagActionFrom(action.flag, action.flagLabel, changes);
    }
    if (action.kind === "deck") {
      const changes: NoteBulkDeckOut["changes"] = [];
      for (const request of requests) {
        if (request.kind !== "deck") {
          continue;
        }
        changes.push(...(await client.moveNotesToDeck(request.body)).changes);
      }
      return deckActionFrom(action.deckId, action.deckPath, changes);
    }
    const changes: NoteBulkTagsOut["changes"] = [];
    for (const request of requests) {
      if (request.kind !== "tag") {
        continue;
      }
      changes.push(...(await client.addTagsToNotes(request.body)).changes);
    }
    return tagActionFrom(action.tags, changes);
  }

  async function executeHistory(direction: "undo" | "redo") {
    if (busy || pendingDrop !== null) {
      return;
    }
    const current = historyRef.current;
    const action = direction === "undo" ? peekUndo(current) : peekRedo(current);
    if (action === null) {
      return;
    }
    setBusy(true);
    setError(null);
    showMessage(null);
    try {
      if (direction === "undo") {
        await performInverse(action);
        setHistory((state) => commitUndo(state, action));
        showMessage(`Undid: ${action.label}.`, "redo");
      } else {
        const refreshed = await performForward(action);
        setHistory((state) => commitRedo(state, refreshed));
        showMessage(
          refreshed === null
            ? "Nothing changed."
            : `Redid: ${refreshed.label}.`,
          refreshed === null ? null : "undo",
        );
      }
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update the cards.",
      );
      if (caught instanceof FsrsCardsApiError && caught.status === 404) {
        setHistory((state) =>
          direction === "undo" ? discardUndo(state) : discardRedo(state),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function undoLast() {
    void executeHistory("undo");
  }

  function redoLast() {
    void executeHistory("redo");
  }

  function onPanelKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const target = event.target as Element | null;
    // Alt+H opens the focused card's repetition history. It is allowed inside
    // the search box because it is not a character-producing chord.
    if (
      resolveReviewHistoryOpenShortcut(
        {
          key: event.key,
          code: event.code,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.nativeEvent.isComposing,
          altGraph: event.getModifierState?.("AltGraph") ?? false,
          target,
        },
        { allowEditable: true },
      )
    ) {
      const row =
        (page?.items ?? []).find(
          (candidate) => candidate.card_id === focusedCardId,
        ) ?? activeRow;
      if (row) {
        event.preventDefault();
        event.stopPropagation();
        events.emit("reviewHistory.openRequested", {
          cardId: row.card_id,
          cardLabel: row.sort_field,
          source: "browse",
        });
      }
      return;
    }
    if (
      target?.closest(
        "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [data-testid='browser-edit-card'], [data-testid='notes-panel']",
      )
    ) {
      return;
    }
    // Menu shortcuts first; they include Alt chords the drag history ignores.
    const shortcut = resolveBrowseShortcut({
      key: event.key,
      code: event.code,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      repeat: event.repeat,
      isComposing: event.nativeEvent.isComposing,
      altGraph: event.getModifierState?.("AltGraph") ?? false,
      target,
    });
    if (shortcut !== null) {
      event.preventDefault();
      event.stopPropagation();
      handleMenuAction(shortcut);
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat) {
      return;
    }
    const key = event.key.toLowerCase();
    const redo = (key === "z" && event.shiftKey) || key === "y";
    const undo = key === "z" && !event.shiftKey;
    if (!undo && !redo) {
      return;
    }
    if (busy || pendingDrop !== null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void executeHistory(undo ? "undo" : "redo");
  }

  /**
   * The rows a drop is planned against: a whole-match selection spans pages,
   * so planning from the visible page alone would miss most of it.
   */
  function dropSourceRows(): readonly BrowserRowOut[] {
    return matchSelection?.rows ?? page?.items ?? [];
  }

  function dropCardsOnFlag(flag: number, event: ReactDragEvent<HTMLElement>) {
    const payload = droppedCards(event);
    if (payload === null || busy) {
      return;
    }
    const plan = planFlagDrop(dropSourceRows(), payload, flag);
    const flagLabel = FLAG_LABELS[flag] ?? `Flag ${flag}`;
    if (plan.cardCount === 0) {
      showMessage(
        flag === 0
          ? "None of the selected cards has a flag."
          : `Every selected card already has the ${flagLabel} flag.`,
      );
      return;
    }
    const cards = `${plan.cardCount} card${plan.cardCount === 1 ? "" : "s"}`;
    queueDrop({
      kind: "flags",
      cardCount: plan.cardCount,
      title: flag === 0 ? "Clear flag?" : "Set flag?",
      message:
        flag === 0
          ? `Clear the flag on ${cards}?`
          : `Set the ${flagLabel} flag on ${cards}?`,
      confirmLabel: flag === 0 ? "Clear flag" : "Set flag",
      run: () =>
        executeBulk(async () => {
          const changes: CardBulkFlagOut["changes"] = [];
          let cards = 0;
          for (const cardIds of chunkBulk(plan.cardIds)) {
            const result = await client.setCardFlags({ card_ids: cardIds, flag });
            cards += result.cards;
            changes.push(...result.changes);
          }
          return {
            text: `Flag set on ${cards} card${cards === 1 ? "" : "s"}.`,
            action: flagActionFrom(flag, flagLabel, changes),
          };
        }),
    });
  }

  function dropCardsOnDeck(
    deckId: string,
    deckPath: string,
    event: ReactDragEvent<HTMLElement>,
  ) {
    const payload = droppedCards(event);
    if (payload === null || busy) {
      return;
    }
    const plan = planDeckDrop(dropSourceRows(), payload, deckId);
    if (plan.noteCount === 0) {
      showMessage(`These notes are already in ${deckPath}.`);
      return;
    }
    const cards = `${plan.cardCount} card${plan.cardCount === 1 ? "" : "s"}`;
    const notes = `${plan.noteCount} note${plan.noteCount === 1 ? "" : "s"}`;
    queueDrop({
      kind: "deck",
      cardCount: plan.cardCount,
      title: "Move cards?",
      message: `Move ${cards} (${notes}) to “${deckPath}”?`,
      hint: "Every card of these notes moves.",
      confirmLabel: "Move cards",
      run: () =>
        executeBulk(async () => {
          const changes: NoteBulkDeckOut["changes"] = [];
          let notes = 0;
          for (const noteIds of chunkBulk(plan.noteIds)) {
            const result = await client.moveNotesToDeck({
              note_ids: noteIds,
              deck_id: deckId,
            });
            notes += result.notes;
            changes.push(...result.changes);
          }
          return {
            text:
              notes === 0
                ? `These notes are already in ${deckPath}.`
                : `Moved ${notes} note${notes === 1 ? "" : "s"} to ${deckPath}.`,
            action: deckActionFrom(deckId, deckPath, changes),
          };
        }),
    });
  }

  function dropCardsOnTag(tag: string, event: ReactDragEvent<HTMLElement>) {
    const payload = droppedCards(event);
    if (payload === null || busy) {
      return;
    }
    const plan = planTagDrop(dropSourceRows(), payload, tag);
    if (plan.noteCount === 0) {
      showMessage(`Every selected note already has “${tag}”.`);
      return;
    }
    const cards = `${plan.cardCount} card${plan.cardCount === 1 ? "" : "s"}`;
    const notes = `${plan.noteCount} note${plan.noteCount === 1 ? "" : "s"}`;
    queueDrop({
      kind: "tags",
      cardCount: plan.cardCount,
      title: "Add tag?",
      message: `Add “${tag}” to ${notes} (${cards})?`,
      hint: "Notes that already have the tag stay unchanged.",
      confirmLabel: "Add tag",
      run: () =>
        executeBulk(async () => {
          const changes: NoteBulkTagsOut["changes"] = [];
          let notes = 0;
          for (const noteIds of chunkBulk(plan.noteIds)) {
            const result = await client.addTagsToNotes({
              note_ids: noteIds,
              tags: [tag],
            });
            notes += result.notes;
            changes.push(...result.changes);
          }
          return {
            text:
              notes === 0
                ? `Every selected note already has “${tag}”.`
                : `Added “${tag}” to ${notes} note${notes === 1 ? "" : "s"}.`,
            action: tagActionFrom([tag], changes),
          };
        }),
    });
  }

  function exportSelection(format: ExportFormat) {
    if (selectedNoteIds.length === 0) {
      return;
    }
    events.emit("transfer.exportRequested", {
      format,
      scope: { kind: "notes", note_ids: selectedNoteIds },
    });
  }

  function requestDeleteNotes() {
    const noteIds = [...new Set(selectedRows.map((row) => row.note_id))];
    if (noteIds.length === 0) {
      return;
    }
    setDeleteConfirm(noteIds);
  }

  async function deleteNotes(noteIds: string[]) {
    // The hovered row disappears without a pointerleave; stop the preview (and
    // any pending reveal) before the asynchronous refetch.
    clearRowPreview();
    setBusy(true);
    setError(null);
    showMessage(null);
    try {
      await runBounded(noteIds, async (noteId) => {
        await client.deleteNote(noteId);
        events.emit("note.deleted", { noteId });
      });
      showMessage(
        `${noteIds.length} note${noteIds.length === 1 ? "" : "s"} moved to the Recycle Bin.`,
      );
      setSelected([]);
      anchorRef.current = null;
      setFocusedCardId(null);
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not delete the notes.",
      );
    } finally {
      setBusy(false);
    }
  }

  const updateEditorPane = useCallback((patch: Partial<EditorPanePrefs>) => {
    setEditorPane((current) => {
      const next = { ...current, ...patch };
      saveEditorPane(next);
      return next;
    });
  }, []);

  const setEditorOpen = useCallback(
    (open: boolean, options: { persist?: boolean } = {}) => {
      updateEditorPane({ open });
      if (options.persist) {
        persistEditorOpen(open);
      }
    },
    // persistEditorOpen is hoisted and only touches refs and the client.
    [updateEditorPane],
  );

  /**
   * Store the pane's open state with the user's account settings. The PATCH is
   * version-gated, so a stale cached version refetches once before giving up.
   */
  function persistEditorOpen(open: boolean) {
    editorOpenTouchedRef.current = true;
    const patch = async (version: number) => {
      const updated = await client.updateSettings({
        version,
        browser: { editor_open: open },
      });
      settingsVersionRef.current = updated.version;
    };
    void (async () => {
      try {
        let version = settingsVersionRef.current;
        if (version === null) {
          const settings = await client.getSettings();
          version = settings.version;
          settingsVersionRef.current = version;
        }
        await patch(version);
      } catch (caught) {
        if (!(caught instanceof FsrsCardsApiError) || caught.status !== 409) {
          return;
        }
        try {
          const fresh = await client.getSettings();
          settingsVersionRef.current = fresh.version;
          await patch(fresh.version);
        } catch {
          // Keep the local state; the next toggle tries again.
        }
      }
    })();
  }

  function openEditorWindow() {
    // The window shows the card the embedded editor is on. If the pane was
    // opened without loading a row, fall back to the selection or focused row.
    let cardId = editorActiveCardRef.current ?? editorCardId;
    if (!editingNew && editorNoteId === null) {
      const focusedRow = (page?.items ?? []).find(
        (item) => item.card_id === focusedCardId,
      );
      const noteId =
        pageSelectedRows[0]?.note_id ?? focusedRow?.note_id ?? null;
      if (noteId !== null) {
        setEditorNoteId(noteId);
      }
      if (cardId === null) {
        cardId =
          (pageSelectedRows[0]?.note_id === noteId
            ? pageSelectedRows[0].card_id
            : null) ??
          (focusedRow?.note_id === noteId ? focusedRow.card_id : null);
      }
    }
    setEditorWindowCardId(cardId);
    editorPaneWasOpenRef.current = editorPane.open;
    setEditorWindowOpen(true);
    setEditorFocusOnOpen(false);
    if (editorPane.open) {
      updateEditorPane({ open: false });
    }
  }

  function closeEditorWindow() {
    setEditorWindowOpen(false);
    if (editorPaneWasOpenRef.current) {
      updateEditorPane({ open: true });
    }
    editorPaneWasOpenRef.current = false;
    // Return to the browser on the same card: refocus its row and keep it in
    // view once the restored pane has settled the table's height.
    const cardId = focusedCardId ?? activeRow?.card_id ?? null;
    if (cardId === null) {
      return;
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        focusRow(cardId);
      });
    });
  }

  function revealEditor(row: BrowserRowOut | null = activeRow) {
    editorOpenTouchedRef.current = true;
    setEditorFocusOnOpen(true);
    if (row) {
      setEditorNoteId(row.note_id);
      setEditingNew(false);
    }
    updateEditorPane({ open: true });
  }

  function beginEditorResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    const workspace = workspaceRef.current;
    if (!workspace) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = workspace.getBoundingClientRect();
    editorDragRef.current = {
      start: editorPane.dock === "bottom" ? event.clientY : event.clientX,
      size: editorPane.size,
      extent: editorPane.dock === "bottom" ? rect.height : rect.width,
    };
  }

  function moveEditorResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = editorDragRef.current;
    if (drag === null) {
      return;
    }
    const delta =
      ((editorPane.dock === "bottom"
        ? drag.start - event.clientY
        : drag.start - event.clientX) /
        Math.max(drag.extent, 1)) *
      100;
    setEditorPane((current) => ({
      ...current,
      size: clampEditorSize(drag.size + delta),
    }));
  }

  function endEditorResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (editorDragRef.current === null) {
      return;
    }
    editorDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    saveEditorPane(editorPane);
  }

  function keyEditorResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    if (editorPane.dock === "bottom") {
      if (event.key === "ArrowUp") {
        next = editorPane.size + 2;
      } else if (event.key === "ArrowDown") {
        next = editorPane.size - 2;
      }
    } else if (event.key === "ArrowLeft") {
      next = editorPane.size + 2;
    } else if (event.key === "ArrowRight") {
      next = editorPane.size - 2;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    updateEditorPane({ size: clampEditorSize(next) });
  }

  function filterWidthUpperBound(): number {
    const bodyWidth =
      bodyRef.current?.clientWidth ?? MAX_FILTER_WIDTH + MIN_TABLE_WIDTH;
    return Math.max(
      MIN_FILTER_WIDTH,
      Math.min(MAX_FILTER_WIDTH, bodyWidth - MIN_TABLE_WIDTH),
    );
  }

  function updateFilterWidth(width: number): number {
    const next = clampFilterWidth(width, filterWidthUpperBound());
    filterWidthRef.current = next;
    setFilterWidth(next);
    return next;
  }

  function beginFilterResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.active = "true";
    filterDragRef.current = {
      startX: event.clientX,
      startWidth:
        filtersRef.current?.getBoundingClientRect().width ??
        filterWidthRef.current,
    };
  }

  function moveFilterResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = filterDragRef.current;
    if (!drag) {
      return;
    }
    updateFilterWidth(drag.startWidth + event.clientX - drag.startX);
  }

  function endFilterResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!filterDragRef.current) {
      return;
    }
    filterDragRef.current = null;
    delete event.currentTarget.dataset.active;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    saveFilterWidth(filterWidthRef.current);
  }

  function keyFilterResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 40 : 10;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = filterWidthRef.current - step;
    } else if (event.key === "ArrowRight") {
      next = filterWidthRef.current + step;
    } else if (event.key === "Home") {
      next = MIN_FILTER_WIDTH;
    } else if (event.key === "End") {
      next = filterWidthUpperBound();
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    updateFilterWidth(next);
    saveFilterWidth(filterWidthRef.current);
  }

  function updateSearchSplit(value: number): number {
    const next = clampSearchSplit(value);
    searchSplitRef.current = next;
    setSearchSplit(next);
    return next;
  }

  function beginSearchSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    const width = searchFieldsRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.active = "true";
    searchSplitDragRef.current = {
      startX: event.clientX,
      startShare: searchSplitRef.current,
      width,
    };
  }

  function moveSearchSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = searchSplitDragRef.current;
    if (!drag) {
      return;
    }
    updateSearchSplit(
      drag.startShare + (event.clientX - drag.startX) / Math.max(drag.width, 1),
    );
  }

  function endSearchSplitResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!searchSplitDragRef.current) {
      return;
    }
    searchSplitDragRef.current = null;
    delete event.currentTarget.dataset.active;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    saveSearchSplit(searchSplitRef.current);
  }

  function keySearchSplitResize(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = searchSplitRef.current - step;
    } else if (event.key === "ArrowRight") {
      next = searchSplitRef.current + step;
    } else if (event.key === "Home") {
      next = MIN_SEARCH_SPLIT;
    } else if (event.key === "End") {
      next = MAX_SEARCH_SPLIT;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    updateSearchSplit(next);
    saveSearchSplit(searchSplitRef.current);
  }

  function resetSearchSplit() {
    updateSearchSplit(DEFAULT_SEARCH_SPLIT);
    saveSearchSplit(DEFAULT_SEARCH_SPLIT);
  }

  /**
   * The embedded editor is a 3.4k-line component. It used to receive fresh
   * callbacks and a fresh controls object on every Browse render (typing in
   * search, hovering a row, opening a menu), so it re-rendered constantly.
   * These handles are stable; `BrowserEditCard` is memoized on them.
   */
  const toggleEditorPaneMode = useCallback(() => {
    setEditorPaneMode((current) =>
      current === "split" ? "editor" : "split",
    );
  }, []);
  const closeEditor = useCallback(() => {
    setEditorFocusOnOpen(false);
    setEditorOpen(false, { persist: true });
  }, [setEditorOpen]);
  const openEditorWindowRef = useRef(openEditorWindow);
  openEditorWindowRef.current = openEditorWindow;
  const floatEditor = useCallback(() => {
    openEditorWindowRef.current();
  }, []);
  const browserControls = useMemo(
    () => ({
      dock: editorPane.dock,
      onToggleDock: () =>
        updateEditorPane({
          dock: editorPane.dock === "bottom" ? "right" : "bottom",
        }),
      onHide: closeEditor,
      onFloat: floatEditor,
    }),
    [editorPane.dock, updateEditorPane, closeEditor, floatEditor],
  );

  const editorNode = editorPane.open ? (
    <>
      <div
        className={
          editorPane.dock === "bottom"
            ? styles.editorResizerHorizontal
            : styles.editorResizerVertical
        }
        role="separator"
        aria-label="Resize card editor"
        aria-orientation={editorPane.dock === "bottom" ? "horizontal" : "vertical"}
        aria-valuenow={editorPane.size}
        aria-valuemin={MIN_EDITOR_SIZE}
        aria-valuemax={MAX_EDITOR_SIZE}
        tabIndex={0}
        data-testid="browse-editor-resizer"
        onPointerDown={beginEditorResize}
        onPointerMove={moveEditorResize}
        onPointerUp={endEditorResize}
        onPointerCancel={endEditorResize}
        onKeyDown={keyEditorResize}
      />
      <div
        className={styles.editorPane}
        style={{ flexBasis: `${editorPane.size}%` }}
      >
        <div className={styles.editorHost}>
          <BrowserEditCard
            key={`${editingNew ? "new" : editorNoteId ?? "none"}:${editorReloadToken}`}
            noteId={editingNew ? null : editorNoteId}
            ownerPanelId={instance.id}
            initialCardId={editingNew ? null : editorCardId}
            previewPosition={editorPane.dock === "right" ? "bottom" : "side"}
            paneMode={editorPaneMode}
            onPaneModeToggle={toggleEditorPaneMode}
            hidePaneToggle
            onClose={closeEditor}
            browserControls={browserControls}
            focusOnOpen={editorFocusOnOpen}
            onFocusOnOpenHandled={handleEditorFocusOnOpen}
            onActiveCardChange={handleActiveCardChange}
          />
        </div>
      </div>
    </>
  ) : null;

  const start = page === null || page.total === 0 ? 0 : offset + 1;
  const end = page === null ? 0 : Math.min(offset + page.items.length, page.total);

  return (
    <section
      ref={panelRef}
      className={styles.panel}
      data-testid="browse-panel"
      aria-label={instance.title}
      onKeyDown={onPanelKeyDown}
    >
      <div className={styles.toolbar}>
        <BrowseMenuBar
          context={menuContext}
          onAction={handleMenuAction}
          onOpen={prepareMenu}
        />
        <form
          className={styles.searchForm}
          onSubmit={(event) => {
            event.preventDefault();
            applySearchState(keywordInput, meaningInput);
          }}
        >
          <SearchFields
            keyword={{
              value: keywordInput,
              onChange: updateKeywordInput,
              inputRef: searchInputRef,
              label: "Search cards",
              placeholder:
                pinnedSearch.grammar !== ""
                  ? "Search within the pinned grammar…"
                  : "Search cards — try deck:Default, tag:geo, is:due",
            }}
            meaning={{
              value:
                pinnedSearch.meaning !== ""
                  ? pinnedSearch.meaning
                  : meaningInput,
              onChange: updateMeaningInput,
              inputRef: meaningInputRef,
              label: "Search by meaning",
              placeholder:
                retrieval?.available === false
                  ? "Semantic search unavailable"
                  : "Search by meaning — e.g. cardiac valve",
              disabled:
                pinnedSearch.meaning !== "" ||
                (retrieval !== null && retrieval.available !== true),
              title:
                pinnedSearch.meaning !== ""
                  ? `Pinned meaning: ${pinnedSearch.meaning}. Unpin to edit.`
                  : retrieval?.available === false
                    ? "Semantic search needs the local embedding model"
                    : "Rank the grammar results by meaning; both fields combine with AND",
            }}
            matchCase={matchCase}
            onToggleMatchCase={toggleMatchCase}
            onClear={() => applySearchState("", "")}
            clearDisabled={
              keywordQuery === "" &&
              keywordInput === "" &&
              meaningQuery === "" &&
              meaningInput === "" &&
              noteIdScope === null
            }
            clearTitle={
              pinActive
                ? "Clear the working fields; the pinned search stays"
                : "Clear the search"
            }
            clearTestId="browse-search-clear"
            matchCaseTestId="browse-match-case"
            helpSubject="Browse"
            helpHint="Search syntax: deck:, note:, tag:, is:, flag:, added:, due:, prop: and plain words. The sparkle field searches by meaning."
            fieldsRef={searchFieldsRef}
            fieldsStyle={
              { "--keyword-share": searchSplit } as CSSProperties
            }
            separator={
              <div
                className={styles.searchDivider}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize search fields"
                aria-valuemin={Math.round(MIN_SEARCH_SPLIT * 100)}
                aria-valuemax={Math.round(MAX_SEARCH_SPLIT * 100)}
                aria-valuenow={Math.round(searchSplit * 100)}
                tabIndex={0}
                title="Drag to resize the search fields; use Left/Right arrows; double-click to reset"
                data-testid="browse-search-split"
                onPointerDown={beginSearchSplitResize}
                onPointerMove={moveSearchSplitResize}
                onPointerUp={endSearchSplitResize}
                onPointerCancel={endSearchSplitResize}
                onKeyDown={keySearchSplitResize}
                onDoubleClick={resetSearchSplit}
              />
            }
            beforeMatch={
              <button
                className={styles.searchButton}
                type="submit"
                aria-label="Search"
                title="Search now (Enter)"
              >
                Go
              </button>
            }
            afterMatch={
              <>
                <button
                  type="button"
                  className={styles.iconToggle}
                  aria-pressed={liveSearch}
                  aria-label="Live search"
                  title={
                    liveSearch
                      ? "Live search on: results update as you type"
                      : "Live search off: press Enter to search"
                  }
                  onClick={toggleLiveSearch}
                >
                  <LiveIcon />
                </button>
                <button
                  type="button"
                  className={styles.iconToggle}
                  aria-pressed={pinActive}
                  aria-label={pinActive ? "Unpin search" : "Pin search"}
                  title={
                    pinActive
                      ? "Unpin the search and return it to the fields"
                      : "Pin this complete search so it stays when the fields are cleared"
                  }
                  data-testid="browse-pin-search"
                  disabled={
                    !pinActive &&
                    effectiveGrammar === "" &&
                    effectiveMeaning.trim() === ""
                  }
                  onClick={() => {
                    if (pinActive) {
                      unpinSearch();
                    } else {
                      pinCurrentSearch();
                    }
                  }}
                >
                  <PinIcon />
                </button>
              </>
            }
            afterClear={
              <button
                type="button"
                className={styles.elementFilterButton}
                aria-expanded={filterStripVisible}
                aria-controls="browse-filter-strip"
                aria-label="Filter rows"
                title={filterTitle}
                data-testid="browse-filter-toggle"
                onClick={toggleFilterStrip}
              >
                <FunnelIcon />
                Filter
                {filterBadgeCount > 0 ? (
                  <span className={styles.elementFilterBadge}>
                    {filterBadgeCount}
                  </span>
                ) : null}
              </button>
            }
          />
        </form>
        <span className={styles.spacer} />
        <div
          className={styles.historyGroup}
          role="group"
          aria-label="Drag history"
        >
          <span
            className={styles.historyTooltip}
            data-testid="browse-undo-wrap"
            title={undoTitle(peekUndo(history))}
          >
            <button
              type="button"
              className={styles.historyButton}
              data-testid="browse-undo"
              aria-label="Undo drag change (flags, decks, and tags)"
              disabled={
                history.undo.length === 0 || busy || pendingDrop !== null
              }
              onClick={undoLast}
            >
              <UndoIcon />
            </button>
          </span>
          <span
            className={styles.historyTooltip}
            data-testid="browse-redo-wrap"
            title={redoTitle(peekRedo(history))}
          >
            <button
              type="button"
              className={styles.historyButton}
              data-testid="browse-redo"
              aria-label="Redo drag change (flags, decks, and tags)"
              disabled={
                history.redo.length === 0 || busy || pendingDrop !== null
              }
              onClick={redoLast}
            >
              <RedoIcon />
            </button>
          </span>
        </div>
        <span
          className={styles.cardCount}
          data-testid="browse-card-count"
          aria-live="polite"
        >
          {loading || (liveSearch && searchPending)
            ? "Searching…"
            : searchPending
              ? "Press Enter to search"
              : page === null
                ? "0 cards"
                : page.total > pageSize
                  ? `${start}–${end} of ${page.total}`
                  : `${page.total} card${page.total === 1 ? "" : "s"}`}
          {matchSelection !== null
            ? ` · all ${matchSelection.rows.length} selected`
            : ""}
        </span>
        {(page?.total ?? 0) > pageSize ? (
          <div
            className={styles.pager}
            role="group"
            aria-label="Page navigation"
            data-testid="browse-pager"
          >
            <button
              type="button"
              className={styles.textButton}
              disabled={offset === 0}
              onClick={() => {
                setOffset(Math.max(0, offset - pageSize));
                if (matchSelection === null) {
                  setSelected([]);
                }
                anchorRef.current = null;
                setFocusedCardId(null);
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className={styles.textButton}
              disabled={(page?.total ?? 0) <= offset + pageSize}
              onClick={() => {
                setOffset(offset + pageSize);
                if (matchSelection === null) {
                  setSelected([]);
                }
                anchorRef.current = null;
                setFocusedCardId(null);
              }}
            >
              Next
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className={styles.editorToggle}
          aria-pressed={editorPane.open}
          aria-label={
            editorPane.open ? "Hide card editor pane" : "Show card editor pane"
          }
          title={
            editorPane.open
              ? "Hide the card editor pane"
              : "Show the card editor pane"
          }
          data-testid="browse-editor-toggle"
          onClick={() => {
            if (editorPane.open) {
              setEditorOpen(false, { persist: true });
            } else {
              revealEditor();
              persistEditorOpen(true);
            }
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M4 5h16v14H4V5Zm2 2v10h12V7H6Zm2 8h8v2H8v-2Zm0-4h8v2H8V9Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className={styles.floatButton}
          aria-label="Open the card editor in a window"
          title="Open the card editor as a floating window"
          data-testid="browse-editor-window"
          onClick={openEditorWindow}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M4 4h11v8H4V4Zm2 2v4h7V6H6Zm3 5h11v9H9v-9Zm2 2v5h7v-5h-7Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className={styles.textButton}
          title="Save the current search with a name"
          disabled={effectiveGrammar === "" && effectiveMeaning.trim() === ""}
          onClick={() => setSaveOpen(true)}
        >
          Save search…
        </button>
      </div>

      {filterStripVisible && filterRows !== null ? (
        <BrowseFilterStrip
          rows={filterRows}
          onRowsChange={setFilterRows}
          onApply={applyFilterRows}
          onClear={clearFilterRows}
          onOpenSaved={() => setFilterManagerOpen(true)}
          previewCount={previewFilterRows}
          rowLimit={filterRowLimit}
          deckPaths={deckPaths.map((deck) => deck.path)}
          tags={tags}
          currentDeckPath={currentDeckPathForFilter()}
          noteTypes={noteTypes.map((noteType) => ({
            key: noteType.key,
            name: noteType.name,
          }))}
          importanceLabels={importanceLabels}
          rsdDefaultDate={rsdDefault}
        />
      ) : null}

      {pinActive ||
      (semanticActive && showSemanticIndex && retrieval) ||
      (semanticRequested &&
        retrieval !== null &&
        retrieval.available !== true) ||
      showSemanticCap ? (
        <div className={styles.semanticBar} data-testid="browse-pin-bar">
          {pinActive ? (
            <span className={styles.scopeChip}>
              Pinned:
              {pinnedSearch.grammar !== "" ? (
                <code>{pinnedSearch.grammar}</code>
              ) : null}
              {pinnedSearch.meaning !== "" ? (
                <span className={styles.pinnedMeaning}>
                  meaning: <code>{pinnedSearch.meaning}</code>
                </span>
              ) : null}
              <button
                type="button"
                className={styles.scopeClear}
                aria-label="Unpin search"
                title="Unpin the search and return it to the fields"
                onClick={unpinSearch}
              >
                ×
              </button>
            </span>
          ) : null}
          {semanticActive && showSemanticIndex && retrieval ? (
            <>
              <span>
                Semantic index:{" "}
                {semanticIndexCounts.available
                  ? semanticIndexCounts.indexed
                  : retrieval.indexed}
                /
                {semanticIndexCounts.available
                  ? semanticIndexCounts.total
                  : retrieval.total}
              </span>
              <button
                type="button"
                className={styles.indexButton}
                onClick={() => semanticIndex.openDialog()}
              >
                {indexing ? "Indexing…" : "Manage index…"}
              </button>
            </>
          ) : null}
          {showSemanticCap ? (
            <span>
              Showing the closest {semanticMatches.size} of {semanticMatched}{" "}
              notes
            </span>
          ) : null}
          {semanticRequested &&
          retrieval !== null &&
          retrieval.available !== true ? (
            <span>
              Semantic search is unavailable; showing keyword results.
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className={styles.message} role="status">
          {message}
          {messageAction ? (
            <button
              type="button"
              className={styles.messageAction}
              disabled={busy}
              onClick={messageAction === "undo" ? undoLast : redoLast}
            >
              {messageAction === "undo" ? "Undo" : "Redo"}
            </button>
          ) : null}
        </p>
      ) : null}

      {noteIdScope ? (
        <div className={styles.noteScope} data-testid="browse-note-scope">
          <span>
            {noteIdScope.ids.length === noteIdScope.total
              ? `Showing ${noteIdScope.ids.length} imported note${
                  noteIdScope.ids.length === 1 ? "" : "s"
                }.`
              : `Showing the first ${noteIdScope.ids.length} of ${noteIdScope.total} imported notes. The full import log has the rest.`}
          </span>
          <button
            type="button"
            className={styles.textButton}
            data-testid="browse-note-scope-clear"
            onClick={() => {
              setNoteIdScope(null);
              resetViewState();
            }}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div className={styles.body} ref={bodyRef}>
        {filtersVisible ? (
        <aside
          className={styles.filters}
          style={{ width: filterWidth }}
          aria-label="Browse filters"
          ref={filtersRef}
        >
          <div className={styles.filterSearchRow}>
            <input
              ref={sidebarFilterRef}
              className={styles.sidebarSearch}
              type="search"
              aria-label="Filter sidebar"
              placeholder="Filter tree…"
              value={sidebarSearch}
              onChange={(event) => {
                setSidebarSearch(event.target.value);
                setSidebarReveal("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  setSidebarReveal(sidebarNeedle);
                  setRevealTick((value) => value + 1);
                }
              }}
            />
            <button
              type="button"
              className={styles.filterStackToggle}
              data-testid="browse-sections-toggle"
              aria-label={
                anySectionExpanded
                  ? "Collapse all sections"
                  : "Expand all sections"
              }
              title={
                anySectionExpanded
                  ? "Collapse every section; headers stay visible"
                  : "Expand every section"
              }
              onClick={
                anySectionExpanded
                  ? collapseAllSidebarSections
                  : expandAllSidebarSections
              }
            >
              {anySectionExpanded ? "⊟" : "⊞"}
            </button>
          </div>
          <div className={styles.filterStack} data-testid="browse-filter-stack">
            {browseSections.map(({ id, expanded }) => {
              const reorderable = id !== "saved" && id !== "today";
              return (
                <FilterSection
                  key={id}
                  title={browseSectionTitle(id)}
                  open={expanded}
                  onToggle={() => toggleSidebarSection(id)}
                  onReset={
                    reorderable
                      ? () => {
                          setSidebarReveal("");
                          resetToFullCollection();
                        }
                      : undefined
                  }
                  resetEnabled={hasCurrentSearch || noteIdScope !== null}
                  drag={
                    reorderable
                      ? {
                          dragging: draggingSection === id,
                          dropPosition:
                            sectionDrop?.id === id ? sectionDrop.position : null,
                          onDragStart: (event) => startSectionDrag(id, event),
                          onDragOver: (event) => dragOverSection(id, event),
                          onDragLeave: (event) => leaveSection(id, event),
                          onDrop: (event) => dropSection(id, event),
                          onDragEnd: endSectionDrag,
                          onMove: (delta) => moveSectionBy(id, delta),
                        }
                      : undefined
                  }
                >
                  {id === "saved" ? (
                    <>
                      {visibleSavedSearches.length === 0 ? (
                        <div className={styles.savedRow}>
                          <span className={styles.filterEmpty}>
                            {savedSearches.length === 0
                              ? "No saved searches yet."
                              : "No matches."}
                          </span>
                          <button
                            type="button"
                            className={styles.saveSearchInline}
                            title="Save the current search with a name"
                            disabled={
                              effectiveGrammar === "" &&
                              effectiveMeaning.trim() === ""
                            }
                            onClick={() => setSaveOpen(true)}
                          >
                            Save current search
                          </button>
                        </div>
                      ) : (
                        visibleSavedSearches.map((search) => (
                          <div key={search.name} className={styles.savedRow}>
                            <FilterButton
                              label={search.name}
                              query={search.query}
                              active={
                                effectiveGrammar === search.query &&
                                effectiveMeaning === (search.semantic ?? "")
                              }
                              highlight={revealing}
                              onClick={() => applySavedSearch(search)}
                              onContextMenu={(event) =>
                                openTreeReviewMenu(
                                  event,
                                  savedSearchReviewTarget(search, busy),
                                )
                              }
                            />
                            <button
                              type="button"
                              className={styles.removeSaved}
                              aria-label={`Remove saved search ${search.name}`}
                              title="Remove saved search"
                              onClick={() => removeSearch(search.name)}
                            >
                              ×
                            </button>
                          </div>
                        ))
                      )}
                      {savedSearches.length > 0 ? (
                        <button
                          type="button"
                          className={styles.saveSearchRow}
                          title="Save the current search with a name"
                          disabled={
                            effectiveGrammar === "" &&
                            effectiveMeaning.trim() === ""
                          }
                          onClick={() => setSaveOpen(true)}
                        >
                          <span aria-hidden="true">＋</span> Save current
                          search…
                        </button>
                      ) : null}
                    </>
                  ) : id === "today" ? (
                    <>
                      {visibleToday.map((entry) => {
                        const value = todayFacetValue(entry);
                        const state = rowState("today", value.key);
                        const target = rowTarget("today", value);
                        return (
                          <FilterButton
                            key={entry.query}
                            label={`${entry.label}${countSuffix(
                              counts?.today[entry.countKey],
                            )}`}
                            query={entry.query}
                            title={entry.hint}
                            active={state === "included"}
                            excluded={state === "excluded"}
                            selectionTarget={target}
                            highlight={revealing}
                            dot={entry.dot}
                            onClick={(event) => applyFilterTarget(target, event)}
                            onContextMenu={(event) =>
                              openTreeReviewMenu(
                                event,
                                todayReviewTarget(
                                  entry,
                                  counts?.today[entry.countKey],
                                  busy,
                                ),
                              )
                            }
                          />
                        );
                      })}
                    </>
                  ) : (
                    renderSectionBody(id)
                  )}
                </FilterSection>
              );
            })}
          </div>
        </aside>
        ) : null}
        {filtersVisible ? (
          <div
            className={styles.filterResizer}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize filter pane"
            aria-valuemin={MIN_FILTER_WIDTH}
            aria-valuemax={MAX_FILTER_WIDTH}
            aria-valuenow={Math.round(filterWidth)}
            tabIndex={0}
            title="Drag to resize the filter pane; use Left/Right arrows"
            data-testid="browse-filter-resizer"
            onPointerDown={beginFilterResize}
            onPointerMove={moveFilterResize}
            onPointerUp={endFilterResize}
            onPointerCancel={endFilterResize}
            onKeyDown={keyFilterResize}
          />
        ) : null}

        <div className={styles.main}>
          <div
            className={
              editorPane.dock === "right"
                ? styles.workspaceRight
                : styles.workspaceBottom
            }
            ref={workspaceRef}
          >
            <div className={styles.tableSection}>
          <div
            className={styles.tableWrap}
            ref={tableWrapRef}
            data-testid="browse-table-wrap"
            // The wrap keeps keyboard browsing alive when the focused row
            // scrolls out of the window.
            tabIndex={-1}
            onKeyDown={handleTableKeyDown}
          >
            {shownColumns.length === 0 && !showMatchColumn ? (
              <div className={styles.noColumns}>
                <p>No columns selected.</p>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={openEmptyColumnMenu}
                >
                  Choose columns…
                </button>
              </div>
            ) : (
            <table
              className={`${styles.table} ${
                loading ? styles.tableLoading : ""
              }`}
              style={{ width: tableWidth }}
              role="grid"
              aria-label="Cards"
              aria-busy={loading}
              aria-multiselectable="true"
              aria-rowcount={tableRowCount + 1}
            >
              <colgroup>
                {showMatchColumn ? (
                  <col
                    style={{
                      width:
                        resolvedWidths.match ??
                        columnWidth(columnWidths, "match"),
                    }}
                  />
                ) : null}
                {shownColumns.map((column) => (
                  <col
                    key={column.id}
                    style={{
                      width:
                        resolvedWidths[column.id] ??
                        columnWidth(columnWidths, column.id),
                    }}
                  />
                ))}
              </colgroup>
              <thead>
                <tr role="row" aria-rowindex={1}>
                  {showMatchColumn ? (
                    <th
                      role="columnheader"
                      className={`${styles.numeric} ${styles.matchColumn} ${columnClasses("match", true, true) ?? ""}`.trim()}
                      aria-label="Match"
                      style={pinnedStyle("match")}
                      aria-sort={
                        sort === "relevance"
                          ? direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      onContextMenu={(event) =>
                        openColumnMenu(event, "match")
                      }
                    >
                      <button
                        type="button"
                        className={styles.headerButton}
                        title="Semantic match rank and similarity"
                        onClick={toggleMatchSort}
                        onContextMenu={(event) =>
                          openColumnMenu(event, "match")
                        }
                      >
                        Match
                        {sort === "relevance"
                          ? direction === "asc"
                            ? " ▲"
                            : " ▼"
                          : ""}
                      </button>
                      <span
                        className={styles.columnResizer}
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label="Resize Match column"
                        aria-valuenow={
                          resolvedWidths.match ??
                          columnWidth(columnWidths, "match")
                        }
                        aria-valuemin={minWidthFor("match")}
                        aria-valuemax={800}
                        onPointerDown={(event) =>
                          beginColumnResize(event, "match")
                        }
                        onPointerMove={moveColumnResize}
                        onPointerUp={endColumnResize}
                        onLostPointerCapture={endColumnResize}
                        onDoubleClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setColumnWidths((current) =>
                            resetColumnWidth(current, "match"),
                          );
                        }}
                        onKeyDown={(event) =>
                          keyColumnResize(event, "match")
                        }
                      />
                    </th>
                  ) : null}
                  {shownColumns.map((column) => (
                    <th
                      key={column.id}
                      role="columnheader"
                      data-note-role={column.noteRole}
                      className={
                        [
                          columnClasses(
                            column.id,
                            column.numeric === true,
                            true,
                          ),
                          column.noteRole === "user"
                            ? styles.noteFieldUser
                            : column.noteRole === "ai"
                              ? styles.noteFieldAi
                              : undefined,
                        ]
                          .filter(Boolean)
                          .join(" ") || undefined
                      }
                      aria-label={column.label}
                      style={pinnedStyle(column.id)}
                      aria-sort={
                        (column.sort === sort && sort !== "none") ||
                        (column.id === "rsd" && rsdSortActive)
                          ? direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      title={
                        column.id === "rsd"
                          ? appliedRsd !== null
                            ? `${column.label} — ${appliedRsd.targetDate}`
                            : `${column.label} — Apply an RSD date in the filter to compute values.`
                          : `${column.label} — ${column.description}`
                      }
                      onContextMenu={(event) =>
                        openColumnMenu(event, column.id)
                      }
                    >
                      {column.sort ? (
                        <button
                          type="button"
                          className={styles.headerButton}
                          aria-label={column.label}
                          onClick={() => toggleSort(column)}
                          onContextMenu={(event) =>
                            openColumnMenu(event, column.id)
                          }
                        >
                          {column.heading}
                          {column.sort === sort && sort !== "none"
                            ? direction === "asc"
                              ? " ▲"
                              : " ▼"
                            : ""}
                        </button>
                      ) : column.id === "rsd" && appliedRsd !== null ? (
                        <button
                          type="button"
                          className={styles.headerButton}
                          aria-label={`${column.label} on ${appliedRsd.targetDate}`}
                          onClick={() => toggleSort(column)}
                          onContextMenu={(event) =>
                            openColumnMenu(event, column.id)
                          }
                        >
                          {column.heading}
                          {rsdSortActive
                            ? direction === "asc"
                              ? " ▲"
                              : " ▼"
                            : ""}
                        </button>
                      ) : (
                        <span
                          className={styles.headerStatic}
                          aria-label={column.label}
                          onContextMenu={(event) =>
                            openColumnMenu(event, column.id)
                          }
                        >
                          {column.heading}
                          {column.id === "rsd" ? " ?" : ""}
                        </span>
                      )}
                      <span
                        className={styles.columnResizer}
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={`Resize ${column.label} column`}
                        aria-valuenow={
                          resolvedWidths[column.id] ??
                          columnWidth(columnWidths, column.id)
                        }
                        aria-valuemin={minWidthFor(column.id)}
                        aria-valuemax={800}
                        onPointerDown={(event) =>
                          beginColumnResize(event, column.id)
                        }
                        onPointerMove={moveColumnResize}
                        onPointerUp={endColumnResize}
                        onLostPointerCapture={endColumnResize}
                        onDoubleClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setColumnWidths((current) =>
                            resetColumnWidth(current, column.id),
                          );
                        }}
                        onKeyDown={(event) =>
                          keyColumnResize(event, column.id)
                        }
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowWindow.topPad > 0 ? (
                  <tr
                    aria-hidden="true"
                    role="presentation"
                    className={styles.spacerRow}
                  >
                    <td
                      colSpan={shownCellKeys.length}
                      style={{ height: rowWindow.topPad }}
                    />
                  </tr>
                ) : null}
                {(page?.items ?? [])
                  .slice(rowWindow.start, rowWindow.end)
                  .map((row, sliceIndex) => (
                  <tr
                    key={row.card_id}
                    role="row"
                    aria-rowindex={rowWindow.start + sliceIndex + 2}
                    ref={(node) => {
                      if (node) {
                        rowRefs.current.set(row.card_id, node);
                      } else {
                        rowRefs.current.delete(row.card_id);
                      }
                    }}
                    className={
                      selectionIdSet.has(row.card_id)
                        ? styles.rowSelected
                        : undefined
                    }
                    style={
                      rowAccent(row) === undefined
                        ? undefined
                        : {
                            boxShadow: `inset 3px 0 0 ${rowAccent(row)}`,
                          }
                    }
                    aria-selected={selectionIdSet.has(row.card_id)}
                    data-card-id={row.card_id}
                    draggable={!busy}
                    tabIndex={
                      rowWindow.start + sliceIndex === renderedRoving ? 0 : -1
                    }
                    onFocus={(event) => {
                      if (event.target === event.currentTarget) {
                        setFocusedCardId(row.card_id);
                      }
                    }}
                    onClick={(event) => rowClick(event, row)}
                    onDoubleClick={() => {
                      clearRowPreview();
                      revealEditor(row);
                    }}
                    onContextMenu={(event) => {
                      clearRowPreview();
                      rowContextMenu(event, row);
                    }}
                    onPointerEnter={(event) =>
                      scheduleRowPreview(row, event.currentTarget, {
                        x: event.clientX,
                        y: event.clientY,
                      })
                    }
                    onPointerMove={(event) => {
                      // Ref-only: the revealed tooltip keeps the position it
                      // sampled when the dwell timer fired.
                      previewPointerRef.current = {
                        x: event.clientX,
                        y: event.clientY,
                      };
                    }}
                    onPointerLeave={clearRowPreview}
                    onPointerDown={clearRowPreview}
                    onDragStart={(event) => {
                      clearRowPreview();
                      startCardDrag(event, row);
                    }}
                    onDragEnd={endCardDrag}
                  >
                    {showMatchColumn ? (
                      <td
                        role="gridcell"
                        className={`${styles.numeric} ${styles.matchColumn} ${columnClasses("match", true, false) ?? ""}`.trim()}
                        style={pinnedStyle("match")}
                      >
                        <SemanticMatchCell
                          match={semanticMatches.get(row.note_id)}
                        />
                      </td>
                    ) : null}
                    {shownColumns.map((column) => (
                      <td
                        key={column.id}
                        role="gridcell"
                        data-note-role={column.noteRole}
                        className={[
                          columnClasses(
                            column.id,
                            column.numeric === true,
                            false,
                          ),
                          isIdentifierColumn(column.id)
                            ? styles.identifierCell
                            : undefined,
                          column.noteRole === "user"
                            ? styles.noteFieldUser
                            : column.noteRole === "ai"
                              ? styles.noteFieldAi
                              : undefined,
                        ]
                          .filter(Boolean)
                          .join(" ") || undefined}
                        style={pinnedStyle(column.id)}
                        title={
                          column.id === "importance"
                            ? importanceTitle(row, importanceLabels)
                            : column.id === "due"
                              ? dueCellTitle(row)
                              : column.id === "rsd"
                                ? rsdCellTitle(
                                    row,
                                    appliedRsd?.targetDate ?? null,
                                  )
                                : undefined
                        }
                      >
                        {column.id === "flag" && row.flag > 0 ? (
                          <span
                            className={styles.flag}
                            style={{ color: flagColor(row.flag) }}
                            title={FLAG_LABELS[row.flag]}
                          >
                            ● {FLAG_LABELS[row.flag]}
                          </span>
                        ) : column.id === "state" ? (
                          <span title={stateLabel(row.state)}>
                            {stateLabel(row.state)}
                            {row.suspended ? " · suspended" : ""}
                            {row.buried ? " · buried" : ""}
                          </span>
                        ) : column.id === "deck" ? (
                          <DeckPathBreadcrumb path={row.deck_path} />
                        ) : column.id === "due" ? (
                          <span className={dueCellClass(row)}>
                            {formatDueDisplay(row, dueDisplay)}
                          </span>
                        ) : column.id === "importance" ? (
                          <span>
                            {importanceCell(
                              row,
                              importanceDisplay,
                              importanceLabels,
                            )}
                          </span>
                        ) : (
                          cellText(row, column.id)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {rowWindow.bottomPad > 0 ? (
                  <tr
                    aria-hidden="true"
                    role="presentation"
                    className={styles.spacerRow}
                  >
                    <td
                      colSpan={shownCellKeys.length}
                      style={{ height: rowWindow.bottomPad }}
                    />
                  </tr>
                ) : null}
              </tbody>
            </table>
            )}
            {!loading && (page?.items.length ?? 0) === 0 ? (
              <div className={styles.empty}>
                <p>
                  {hasSemanticQuery && searchPrefs.minSimilarity > 0
                    ? `No notes meet the minimum similarity (${searchPrefs.minSimilarity}%). Lower it in Settings → Browser search.`
                    : activeFilterMatch !== null
                      ? "No cards match this search and filter."
                      : "No cards match this search."}
                </p>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => applySearchState("", "")}
                >
                  Clear search
                </button>
                {activeFilterMatch !== null ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    data-testid="browse-empty-clear-filter"
                    onClick={clearFilterRows}
                  >
                    Clear filter
                  </button>
                ) : null}
                {pinActive ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={unpinSearch}
                  >
                    Unpin search
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {!editorPane.open ? (
          <div className={styles.selectionBar} data-testid="browse-selection">
            <span data-testid="browse-selection-count">
              {matchSelection !== null
                ? `All ${matchSelection.rows.length} matching card${
                    matchSelection.rows.length === 1 ? "" : "s"
                  } selected`
                : `${selected.length} of ${page?.total ?? 0} card${
                    page?.total === 1 ? "" : "s"
                  } selected`}
            </span>
            <button
              type="button"
              className={styles.textButton}
              disabled={
                (page?.items.length ?? 0) === 0 && matchSelection === null
              }
              onClick={() => {
                if (matchSelection !== null) {
                  clearSelection();
                  return;
                }
                const items = page?.items ?? [];
                if (allSelected) {
                  setSelected([]);
                  anchorRef.current = null;
                  return;
                }
                const ids = items.map((row) => row.card_id);
                setSelected(ids);
                anchorRef.current = ids[0] ?? null;
                setFocusedCardId(ids[0] ?? null);
              }}
            >
              {matchSelection !== null || allSelected
                ? "Select none"
                : "Select all"}
            </button>
            {matchSelection === null &&
            (page?.total ?? 0) > (page?.items.length ?? 0) ? (
              <button
                type="button"
                className={styles.textButton}
                data-testid="browse-select-matching"
                disabled={busy || loading}
                title={`Select every card matching the search, across pages (up to ${MATCH_SELECTION_MAX.toLocaleString()})`}
                onClick={() => void selectAllMatching()}
              >
                Select all {page?.total ?? 0} matching
              </button>
            ) : null}
            <span className={styles.spacer} />
            <button
              type="button"
              className={styles.action}
              disabled={
                (selectedNoteIds.length === 0 && !hasCurrentSearch) || busy
              }
              title="Ask the assistant about the selected cards or active filter"
              onClick={requestAssistant}
            >
              Ask assistant
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={
                (selectedNoteIds.length === 0 && !hasCurrentSearch) || busy
              }
              title="Run a bulk assistant job over the selected cards or active filter"
              onClick={requestBulk}
            >
              Bulk assistant
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={selectedNoteIds.length !== 1}
              title="Find notes semantically related to the selected card"
              onClick={requestRelated}
            >
              Related
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={activeRow === null}
              onClick={() => revealEditor()}
            >
              Edit
            </button>
            <ExportMenu
              label="Export"
              direction="up"
              disabled={selectedRows.length === 0 || busy}
              onExport={(format) => exportSelection(format)}
            />
            <button
              type="button"
              className={styles.action}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => void runCardAction("suspend")}
            >
              Suspend
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => void runCardAction("unsuspend")}
            >
              Unsuspend
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => void runCardAction("bury")}
            >
              Bury
            </button>
            <select
              className={styles.flagSelect}
              aria-label="Set flag on selected cards"
              value=""
              disabled={selectedRows.length === 0 || busy}
              onChange={(event) => {
                if (event.target.value !== "") {
                  void applyFlag(Number(event.target.value));
                }
              }}
            >
              <option value="">Flag…</option>
              {FLAG_LABELS.map((label, flag) => (
                <option key={label} value={flag}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={styles.danger}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => void requestDeleteNotes()}
            >
              Delete
            </button>
          </div>
          ) : null}
            </div>
            {editorNode}
          </div>
        </div>
      </div>

      <div
        ref={measureLayerRef}
        className={styles.measureLayer}
        aria-hidden="true"
      />

      {columnMenuTarget ? (
        <BrowseColumnMenu
          anchor={columnMenuTarget.anchor}
          container={panelRef.current}
          visible={columns}
          availableFields={availableFields}
          activeColumn={columnMenuTarget.column}
          pinnedColumn={pinnedColumn}
          dueDisplay={dueDisplay}
          importanceDisplay={importanceDisplay}
          onPin={pinColumns}
          onUnpin={unpinColumns}
          onDueDisplay={setDueDisplay}
          onImportanceDisplay={setImportanceDisplay}
          onToggle={toggleColumn}
          onToggleField={toggleField}
          onReset={resetColumns}
          onClose={closeColumnMenu}
        />
      ) : null}

      {rowPreview &&
      (rowPreview.dismissed ||
        page?.items.some(
          (item) => item.card_id === rowPreview.row.card_id,
        )) ? (
        <BrowseRowPreview
          key={rowPreview.row.card_id}
          owner={previewOwner}
          row={rowPreview.row}
          pointer={rowPreview.pointer}
          dismissed={rowPreview.dismissed}
          noteTypes={noteTypes}
          container={tableWrapRef.current}
        />
      ) : null}

      {editorWindowOpen ? (
        <EditorWindow
          noteId={editingNew ? null : editorNoteId}
          ownerPanelId={instance.id}
          cardId={editingNew ? null : editorWindowCardId}
          onClose={closeEditorWindow}
          container={panelRef.current}
          onActiveCardChange={handleActiveCardChange}
        />
      ) : null}

      {rowMenu ? (
        <BrowseRowMenu
          key={rowMenu.cardId}
          x={rowMenu.x}
          y={rowMenu.y}
          context={rowMenuContext}
          onAction={handleRowMenuAction}
          onClose={closeRowMenu}
          container={panelRef.current}
        />
      ) : null}

      {treeReviewMenu ? (
        <ContextMenu
          x={treeReviewMenu.x}
          y={treeReviewMenu.y}
          label={`${treeReviewMenu.target.label} actions`}
          testId="browse-filter-menu"
          container={panelRef.current}
          onClose={closeTreeReviewMenu}
          items={[
            reviewContextMenuItem({
              testId: "browse-filter-review",
              disabled: treeReviewMenu.target.disabled,
              title: treeReviewMenu.target.title,
              onSelect: startTreeReview,
            }),
          ]}
        />
      ) : null}

      {tagsDialog !== null ? (
        <BrowseTagsDialog
          mode={tagsDialog}
          noteCount={selectedNoteIds.length}
          busy={busy}
          onSubmit={(tags) =>
            tagsDialog === "add"
              ? void addTagsToSelection(tags)
              : void removeTagsFromSelection(tags)
          }
          onClose={() => setTagsDialog(null)}
        />
      ) : null}

      {deckPickerOpen ? (
        <DeckPickerDialog
          decks={decks}
          currentDeckId={selectionDeck.currentDeckId}
          mixed={selectionDeck.mixed}
          initialDeckId={deckPickerInitialId}
          title="Change deck"
          submitLabel="Move"
          helpTopic="browse"
          subject="change deck"
          hint="Search the deck list, then move the selected notes and their cards."
          busy={busy}
          canSubmit={selectedNoteIds.length > 0}
          coverViewport
          onConfirm={(deckId) => void changeDeck(deckId)}
          onNewDeck={openNewDeckFromPicker}
          onClose={closeDeckPicker}
        />
      ) : null}

      {newDeckOpen ? (
        <NewDeckDialog
          decks={decks}
          coverViewport
          onCreated={handleNewDeckCreated}
          onClose={closeNewDeckFromPicker}
        />
      ) : null}

      {noteTypeDialog ? (
        <BrowseNoteTypeDialog
          rows={noteTypeDialog.rows}
          noteTypes={noteTypeDialog.noteTypes}
          busy={busy}
          error={noteTypeError}
          onSubmit={(target) => void applyNoteTypeChange(target)}
          onClose={() => setNoteTypeDialog(null)}
        />
      ) : null}

      {shortcutsOpen ? (
        <BrowseShortcutsDialog onClose={() => setShortcutsOpen(false)} />
      ) : null}

      {rescheduleCards ? (
        <RescheduleDialog
          cards={rescheduleCards}
          onApply={(changes) => void applyReschedule(changes)}
          onApplyHistory={() => void applyHistoryReschedule()}
          onClose={() => setRescheduleCards(null)}
        />
      ) : null}

      {cardInfo ? (
        <BrowseCardInfoDialog
          row={cardInfo}
          onClose={() => setCardInfo(null)}
          onCopy={(value, label) => void copyIdentifier(value, label)}
        />
      ) : null}

      {saveOpen ? (
        <div
          className={styles.modalBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setSaveOpen(false);
            }
          }}
        >
          <form
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label="Save Search"
            onSubmit={(event) => {
              event.preventDefault();
              saveSearch();
            }}
          >
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Save Search</h2>
              <button
                type="button"
                className={styles.removeSaved}
                aria-label="Close"
                onClick={() => setSaveOpen(false)}
              >
                ×
              </button>
            </div>
            <p className={styles.modalHint}>
              Current search:{" "}
              <code>
                {effectiveGrammar === "" ? "(all cards)" : effectiveGrammar}
              </code>
              {effectiveMeaning.trim() !== "" ? (
                <>
                  {" · "}
                  meaning: <code>{effectiveMeaning}</code>
                </>
              ) : null}
            </p>
            <label className={styles.modalLabel} htmlFor="browse-save-name">
              Name
            </label>
            <input
              id="browse-save-name"
              className={styles.modalInput}
              value={saveName}
              onChange={(event) => setSaveName(event.target.value)}
              autoFocus
            />
            <div className={styles.modalActions}>
              <button type="submit" className={styles.searchButton}>
                Save
              </button>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setSaveOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {pendingDrop ? (
        <DragConfirmDialog
          pendingDrop={pendingDrop}
          busy={busy}
          onCancel={() => setPendingDrop(null)}
          onConfirm={() => {
            const request = pendingDrop;
            setPendingDrop(null);
            void request.run();
          }}
        />
      ) : null}
      {deleteConfirm !== null ? (
        <ConfirmDialog
          confirmation={{
            title: "Move to Recycle Bin?",
            message:
              `Move ${deleteConfirm.length} note${deleteConfirm.length === 1 ? "" : "s"} ` +
              "and all of their cards to the Recycle Bin? You can restore them later.",
            confirmLabel: "Move to Recycle Bin",
          }}
          busy={busy}
          testIdPrefix="browse-delete"
          container={panelRef.current}
          onCancel={() => setDeleteConfirm(null)}
          onConfirm={() => {
            const noteIds = deleteConfirm;
            setDeleteConfirm(null);
            if (noteIds !== null) {
              void deleteNotes(noteIds);
            }
          }}
        />
      ) : null}
      {findDuplicatesOpen ? (
        <FindDuplicatesDialog
          container={panelRef.current}
          noteTypes={noteTypes}
          initialNoteTypeId={
            activeRow === null
              ? null
              : (noteTypes.find((type) => type.key === activeRow.note_type)
                  ?.note_type_id ?? null)
          }
          deckPaths={deckPaths}
          load={(noteTypeId, field) =>
            client.findBrowserDuplicates({ noteTypeId, field })
          }
          onDelete={(noteIds) => {
            setFindDuplicatesOpen(false);
            setDeleteConfirm(noteIds);
          }}
          onClose={() => setFindDuplicatesOpen(false)}
        />
      ) : null}
      {filterManagerOpen ? (
        <BrowseFilterManagerDialog
          container={panelRef.current}
          searches={savedSearches}
          currentFilterFragment={draftFilterFragment}
          currentFilterRsd={
            filterRows === null ? null : rsdFromRows(filterRows)
          }
          onLoad={loadSavedSearch}
          onSaveFilter={(name) => {
            const trimmed = name.trim();
            if (
              savedSearches.some(
                (search) =>
                  search.name.toLowerCase() === trimmed.toLowerCase(),
              )
            ) {
              return "A saved entry with that name already exists.";
            }
            const next = addSavedSearch(
              savedSearches,
              trimmed,
              draftFilterFragment,
              "",
              filterRows === null ? null : rsdFromRows(filterRows),
            );
            setSavedSearches(next);
            saveSavedSearches(next);
            return null;
          }}
          onRename={(oldName, newName) => {
            const trimmed = newName.trim();
            if (
              savedSearches.some(
                (search) =>
                  search.name !== oldName &&
                  search.name.toLowerCase() === trimmed.toLowerCase(),
              )
            ) {
              return "That name is already used.";
            }
            const next = renameSavedSearch(savedSearches, oldName, trimmed);
            if (next === savedSearches) {
              return "Could not rename that entry.";
            }
            setSavedSearches(next);
            saveSavedSearches(next);
            return null;
          }}
          onDelete={(name) => {
            const next = removeSavedSearch(savedSearches, name);
            setSavedSearches(next);
            saveSavedSearches(next);
          }}
          onClose={() => setFilterManagerOpen(false)}
        />
      ) : null}
      <SemanticIndexDialog />
    </section>
  );
}

interface SectionDrag {
  dragging: boolean;
  dropPosition: "before" | "after" | null;
  onDragStart: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDragOver: (event: ReactDragEvent<HTMLElement>) => void;
  onDragLeave: (event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (event: ReactDragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onMove: (delta: -1 | 1) => void;
}

/** The pointer's half of a section's title bar decides before/after. */
function sectionDropPosition(
  section: HTMLElement,
  clientY: number,
): "before" | "after" {
  const header = section.querySelector<HTMLElement>(
    "[data-browse-section-header]",
  );
  const rect = (header ?? section).getBoundingClientRect();
  return clientY < rect.top + rect.height / 2 ? "before" : "after";
}

function FilterSection({
  title,
  open,
  onToggle,
  onReset,
  resetEnabled = false,
  drag,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** Small header action: clear the typed query and the pinned filter. */
  onReset?: () => void;
  resetEnabled?: boolean;
  drag?: SectionDrag;
  children: ReactNode;
}) {
  const bodyId = useId();
  const moveWithKeys = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!drag || !event.altKey) {
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      drag.onMove(-1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      drag.onMove(1);
    }
  };

  const className = [
    styles.filterSection,
    drag?.dragging ? styles.sectionDragging : "",
    drag?.dropPosition === "before" ? styles.sectionDropBefore : "",
    drag?.dropPosition === "after" ? styles.sectionDropAfter : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section
      className={className}
      onDragOver={drag ? (event) => drag.onDragOver(event) : undefined}
      onDragLeave={drag ? (event) => drag.onDragLeave(event) : undefined}
      onDrop={drag ? (event) => drag.onDrop(event) : undefined}
    >
      <div className={styles.filterHeaderRow} data-browse-section-header>
        <button
          type="button"
          className={styles.filterToggle}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          aria-label={`${open ? "Collapse" : "Expand"} ${title} section`}
          onClick={onToggle}
        >
          <span className={styles.chevron} aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
        </button>
        <button
          type="button"
          className={styles.filterHeader}
          data-browse-section-title=""
          draggable={drag !== undefined}
          title={
            drag
              ? "Click to expand or collapse; drag to reorder; Alt+↑/↓ moves it"
              : "Click to expand or collapse"
          }
          onClick={onToggle}
          onDragStart={drag ? (event) => drag.onDragStart(event) : undefined}
          onDragEnd={drag?.onDragEnd}
          onKeyDown={drag ? moveWithKeys : undefined}
        >
          {title}
          {drag ? (
            <span className={styles.sectionGrip} aria-hidden="true">
              ⠿
            </span>
          ) : null}
        </button>
        {onReset ? (
          <button
            type="button"
            className={styles.filterReset}
            data-testid={`browse-section-reset-${title.toLowerCase().replaceAll(" ", "-")}`}
            aria-label={`Clear ${title} filter`}
            title="Clear the typed search and the pinned filter"
            disabled={!resetEnabled}
            onClick={onReset}
          >
            ↺
          </button>
        ) : null}
      </div>
      {open ? (
        <div
          className={styles.filterItems}
          id={bodyId}
          data-browse-section-body=""
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

interface BrowserTagRowModel {
  path: string;
  segment: string;
  total: number;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  active: boolean;
  excluded: boolean;
  highlight: boolean;
  dropping: boolean;
  isRealTag: boolean;
}

const BrowserTagRow = memo(function BrowserTagRow({
  path,
  segment,
  total,
  depth,
  hasChildren,
  collapsed,
  active,
  excluded,
  highlight,
  dropping,
  isRealTag,
  onToggle,
  onFilter,
  onContextMenu,
  onDragOver,
  onDragLeave,
  onDrop,
}: BrowserTagRowModel & {
  onToggle: (path: string) => void;
  onFilter: (
    path: string,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => void;
  onContextMenu: (
    path: string,
    total: number,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => void;
  onDragOver: (key: string, event: ReactDragEvent<HTMLElement>) => void;
  onDragLeave: (key: string, event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (path: string, event: ReactDragEvent<HTMLElement>) => void;
}) {
  return (
    <div
      className={
        dropping
          ? `${styles.tagNode} ${styles.cardDropTarget}`
          : styles.tagNode
      }
      style={depth === 0 ? undefined : { paddingLeft: depth * 12 }}
      data-tag-path={isRealTag ? path : undefined}
      onDragOver={
        isRealTag
          ? (event) => onDragOver(`tag:${path}`, event)
          : undefined
      }
      onDragLeave={
        isRealTag
          ? (event) => onDragLeave(`tag:${path}`, event)
          : undefined
      }
      onDrop={
        isRealTag ? (event) => onDrop(path, event) : undefined
      }
    >
      {hasChildren ? (
        <button
          type="button"
          className={styles.tagToggle}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${path}`}
          aria-expanded={!collapsed}
          onClick={() => onToggle(path)}
        >
          {collapsed ? "▸" : "▾"}
        </button>
      ) : (
        <span className={styles.tagToggleSpacer} aria-hidden="true" />
      )}
      <FilterButton
        label={`${segment} (${total})`}
        query={tagSearch(path)}
        active={active}
        excluded={excluded}
        selectionTarget={{ facet: "tags", value: tagFacetValue(path) }}
        highlight={highlight}
        nearToggle
        onClick={(event) => onFilter(path, event)}
        onContextMenu={(event) => onContextMenu(path, total, event)}
      />
    </div>
  );
});

/**
 * The tag tree rendered as a flat list of expanded rows.
 *
 * Each row is memoized and receives primitives plus stable callbacks, so a
 * selection or hover elsewhere in the Browser does not re-render thousands of
 * tag rows. Collapsed branches are flattened away entirely.
 */
const BrowserTagTree = memo(function BrowserTagTree({
  tree,
  selection,
  collapsedPaths,
  revealOpenPaths,
  revealing,
  sidebarReveal,
  tagNames,
  cardDrop,
  onToggle,
  onFilter,
  onContextMenu,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  tree: TagTreeNode[];
  selection: SidebarSelection;
  collapsedPaths: ReadonlySet<string>;
  revealOpenPaths: ReadonlySet<string>;
  revealing: boolean;
  sidebarReveal: string;
  tagNames: ReadonlySet<string>;
  cardDrop: string | null;
  onToggle: (path: string) => void;
  onFilter: (
    path: string,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => void;
  onContextMenu: (
    path: string,
    total: number,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => void;
  onDragOver: (key: string, event: ReactDragEvent<HTMLElement>) => void;
  onDragLeave: (key: string, event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (path: string, event: ReactDragEvent<HTMLElement>) => void;
}) {
  const rows = useMemo(() => {
    const included = new Set(selection.include.tags.map((value) => value.key));
    const excluded = new Set(selection.exclude.tags.map((value) => value.key));
    const flat: BrowserTagRowModel[] = [];
    const walk = (nodes: TagTreeNode[], depth: number) => {
      for (const node of nodes) {
        const hasChildren = node.children.length > 0;
        const collapsed =
          collapsedPaths.has(node.path) && !revealOpenPaths.has(node.path);
        const key = tagSearch(node.path);
        const isRealTag = tagNames.has(node.path);
        flat.push({
          path: node.path,
          segment: node.segment,
          total: node.total,
          depth,
          hasChildren,
          collapsed,
          active: included.has(key),
          excluded: excluded.has(key),
          highlight:
            revealing &&
            sidebarReveal !== "" &&
            node.path.toLowerCase().includes(sidebarReveal),
          dropping: isRealTag && cardDrop === `tag:${node.path}`,
          isRealTag,
        });
        if (hasChildren && !collapsed) {
          walk(node.children, depth + 1);
        }
      }
    };
    walk(tree, 0);
    return flat;
  }, [
    cardDrop,
    collapsedPaths,
    revealOpenPaths,
    revealing,
    selection,
    sidebarReveal,
    tagNames,
    tree,
  ]);

  return (
    <>
      {rows.map((row) => (
        <BrowserTagRow
          key={row.path}
          {...row}
          onToggle={onToggle}
          onFilter={onFilter}
          onContextMenu={onContextMenu}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        />
      ))}
    </>
  );
});

function FilterButton({
  label,
  query,
  title,
  active,
  excluded = false,
  selectionTarget,
  highlight = false,
  dot,
  nearToggle = false,
  dataFlag,
  dropActive = false,
  onDragOver,
  onDragLeave,
  onDrop,
  onClick,
  onContextMenu,
}: {
  label: string;
  query: string;
  /** Tooltip override; defaults to the raw query. */
  title?: string;
  active: boolean;
  /** Alt-clicked facet value: selected background, struck-through label. */
  excluded?: boolean;
  /** Facet identity for the range DOM and selection data. */
  selectionTarget?: FilterTarget;
  /** Match of a committed sidebar search: deck-selection background. */
  highlight?: boolean;
  dot?: string;
  /** Sits right after a tree toggle, so it needs only a small lead-in. */
  nearToggle?: boolean;
  dataFlag?: number;
  /** A dragged card selection is hovering this flag row. */
  dropActive?: boolean;
  onDragOver?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDragLeave?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDrop?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const selected = active || excluded;
  const baseTitle = title ?? query;
  const tooltip = excluded
    ? `${baseTitle} — excluded`
    : active
      ? `${baseTitle} — included`
      : baseTitle;
  return (
    <button
      type="button"
      className={[
        selected ? styles.filterButtonActive : styles.filterButton,
        excluded ? styles.filterButtonExcluded : "",
        highlight && !selected ? styles.filterButtonHighlight : "",
        dropActive ? styles.filterButtonDrop : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={excluded ? "mixed" : active}
      aria-description={
        excluded ? "Excluded from results" : active ? "Included" : undefined
      }
      data-sidebar-match={highlight ? "true" : undefined}
      data-filter-facet={selectionTarget?.facet}
      data-filter-key={selectionTarget?.value.key}
      data-flag={dataFlag}
      title={tooltip}
      style={nearToggle ? { paddingLeft: 4 } : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {excluded ? (
        <span className={styles.excludedMark} aria-hidden="true">
          −
        </span>
      ) : null}
      {dot ? (
        <span className={styles.dot} style={{ background: dot }} />
      ) : null}
      <span className={styles.filterLabel}>{label}</span>
    </button>
  );
}

function PinIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 3h6l-1 7 4 4H6l4-4-1-7Z" />
      <path d="M12 14v7" />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H10a6 6 0 0 0 0 12h3" />
    </svg>
  );
}
