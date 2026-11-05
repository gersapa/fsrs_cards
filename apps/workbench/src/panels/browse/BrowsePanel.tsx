import type {
  BrowserCounts,
  BrowserPageOut,
  BrowserRowOut,
  BrowserSort,
  CardDueDate,
  DeckOut,
  NoteTypeOut,
  RetrievalStatusOut,
  TagOut,
} from "@fsrs-cards/api-client";
import { FsrsCardsApiError } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { deckPathLabel } from "../../shell/deckPath";
import {
  getMatchCase,
  setMatchCase,
  subscribeMatchCase,
} from "../../shell/matchCase";
import { LiveIcon, SparkleIcon } from "../../shell/searchIcons";
import {
  takePendingBrowseSearchIntent,
  type BrowseSearchIntent,
} from "../../shell/browseSearchIntent";
import { ExportMenu, type ExportFormat } from "../../shell/ExportMenu";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { setBrowseSelection } from "../../shell/browseSelection";
import {
  loadDragConfirmSettings,
  shouldConfirmDrag,
  type DragConfirmKind,
} from "../../shell/dragConfirm";
import { buildTagTree, type TagTreeNode } from "../../shell/tagTree";
import { TODAY_SEARCHES } from "../../shell/todaySearches";
import type { PanelProps } from "../../shell/types";
import { downloadText } from "../../platform/download";
import {
  BROWSE_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  FLAG_LABELS,
  cellText,
  deckSearch,
  filterModeFor,
  flagColor,
  mergeFilter,
  noteTypeSearch,
  rowAccent,
  stateLabel,
  tagSearch,
  visibleColumns,
  type BrowseColumn,
  type BrowseColumnId,
} from "./browseUtils";
import { BrowseCardInfoDialog } from "./BrowseCardInfoDialog";
import { BrowserEditCard } from "./BrowserEditCard";
import { BrowseRowMenu, type RowMenuCloseReason } from "./BrowseRowMenu";
import {
  navigationTarget,
  pageStep,
  rangeIds,
  toggleId,
  type NavigationMode,
} from "./browseNavigation";
import {
  commonFlag,
  type RowMenuActionId,
  type RowMenuContext,
  type RowMenuView,
} from "./rowMenuModel";
import {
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
  forwardRequest,
  inverseRequest,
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
  LIVE_SEARCH_DELAY_MS,
  loadLiveSearch,
  saveLiveSearch,
} from "./liveSearch";
import { loadSemanticSearch, saveSemanticSearch } from "./semanticSearch";
import {
  addSavedSearch,
  loadSavedSearches,
  loadVisibleColumns,
  removeSavedSearch,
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
import styles from "./BrowsePanel.module.css";

const PAGE_SIZE = 100;

/** Keyboard browsing previews rows without remounting the editor per key. */
const EDITOR_PREVIEW_DELAY_MS = 250;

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

const CARD_STATES: Array<{
  label: string;
  query: string;
  countKey: string;
  dot?: string;
}> = [
  { label: "New", query: "is:new", countKey: "new", dot: "var(--success)" },
  { label: "Learning", query: "is:learn", countKey: "learn", dot: "var(--warning)" },
  { label: "Review", query: "is:review", countKey: "review", dot: "var(--accent)" },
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

/** ` (12)` when a count is known, nothing while the counts request is in flight. */
function countSuffix(count: number | undefined): string {
  return count === undefined ? "" : ` (${count})`;
}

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
const SECTION_META: Record<
  SidebarSectionId,
  { title: string; defaultOpen: boolean }
> = {
  flags: { title: "Flags", defaultOpen: true },
  state: { title: "Card State", defaultOpen: true },
  decks: { title: "Decks", defaultOpen: true },
  noteTypes: { title: "Note Types", defaultOpen: true },
  tags: { title: "Tags", defaultOpen: false },
};

export function BrowsePanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [counts, setCounts] = useState<BrowserCounts | null>(null);
  const [query, setQuery] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [liveSearch, setLiveSearch] = useState(() => loadLiveSearch());
  const [semanticSearch, setSemanticSearch] = useState(() =>
    loadSemanticSearch(),
  );
  const [matchCase, setMatchCaseState] = useState(() => getMatchCase());
  const [retrieval, setRetrieval] = useState<RetrievalStatusOut | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [sort, setSort] = useState<BrowserSort>("sort_field");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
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
  const anchorRef = useRef<string | null>(null);
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const editorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rowMenu, setRowMenu] = useState<{
    x: number;
    y: number;
    cardId: string;
  } | null>(null);
  const [dueDialog, setDueDialog] = useState<{
    days: string;
    date: string;
  } | null>(null);
  const [cardInfo, setCardInfo] = useState<BrowserRowOut | null>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestGenerationRef = useRef(0);
  /** Note ids for the committed semantic query, reused across sort/page changes. */
  const semanticCacheRef = useRef<{
    query: string;
    refreshToken: number;
    noteIds: string[];
  } | null>(null);
  const semanticActiveRef = useRef(false);
  const [columns, setColumns] = useState<BrowseColumnId[]>(() =>
    loadVisibleColumns(),
  );
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() =>
    loadSavedSearches(),
  );
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [sidebarSearch, setSidebarSearch] = useState("");
  /** Needle committed with Enter: opens matching sections and tree ancestors. */
  const [sidebarReveal, setSidebarReveal] = useState("");
  /** Bumped on every Enter so re-pressing it re-centers the match. */
  const [revealTick, setRevealTick] = useState(0);
  const filtersRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [collapsedTags, setCollapsedTags] = useState<Set<string>>(new Set());
  const [collapsedDecks, setCollapsedDecks] = useState<Set<string>>(new Set());
  const [sectionOrder, setSectionOrder] = useState<SidebarSectionId[]>(() =>
    loadSectionOrder(),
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
  // The embedded pane hides while the floating editor is open; close restores
  // it only if it had been visible before.
  const editorPaneWasOpenRef = useRef(false);
  // The pager owns the embedded editor's split/preview toggle.
  const [editorPaneMode, setEditorPaneMode] = useState<"split" | "editor">(
    "split",
  );
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const editorDragRef = useRef<{
    start: number;
    size: number;
    extent: number;
  } | null>(null);
  const columnsRef = useRef<HTMLDivElement | null>(null);

  const shownColumns = useMemo(() => visibleColumns(columns), [columns]);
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

  const semanticActive = semanticSearch && retrieval?.available === true;
  const showSemanticIndex =
    semanticActive && retrieval !== null && retrieval.indexed < retrieval.total;
  semanticActiveRef.current = semanticActive;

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
      client.getBrowserCounts(),
    ])
      .then(([deckList, typeList, tagList, countResult]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        setTags(tagList);
        setCounts(countResult);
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

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const generation = ++requestGenerationRef.current;
    setLoading(true);
    const run = async () => {
      let noteIds: string[] | undefined;
      if (semanticActive && query.trim() !== "") {
        const cached = semanticCacheRef.current;
        if (
          cached !== null &&
          cached.query === query &&
          cached.refreshToken === refreshToken
        ) {
          noteIds = cached.noteIds;
        } else {
          let resolved: string[];
          try {
            const result = await client.searchRetrieval(
              {
                query,
                filter: "",
                limit: 30,
              },
              { signal: controller.signal },
            );
            resolved = [...new Set(result.items.map((hit) => hit.note_id))];
          } catch {
            if (controller.signal.aborted) {
              return;
            }
            await refreshRetrieval();
            if (!mounted || generation !== requestGenerationRef.current) {
              return;
            }
            setPage(null);
            setError("Semantic search is unavailable right now.");
            return;
          }
          if (!mounted || generation !== requestGenerationRef.current) {
            return;
          }
          noteIds = resolved;
          semanticCacheRef.current = { query, refreshToken, noteIds };
        }
        if (!mounted || generation !== requestGenerationRef.current) {
          return;
        }
        if (noteIds.length === 0) {
          setPage({ total: 0, offset, limit: PAGE_SIZE, items: [] });
          setError(null);
          return;
        }
      }
      const result = await client.searchBrowserCards({
        query: semanticActive ? "" : query,
        noteIds,
        sort,
        direction,
        limit: PAGE_SIZE,
        offset,
        caseSensitive: matchCase,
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
    query,
    sort,
    direction,
    offset,
    refreshToken,
    semanticActive,
    refreshRetrieval,
    matchCase,
  ]);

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
    ];
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [events]);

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

  useEffect(() => {
    if (!columnsOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!columnsRef.current?.contains(event.target as Node)) {
        setColumnsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [columnsOpen]);

  useEffect(() => {
    return () => {
      clearLiveTimer();
      requestGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => subscribeMatchCase(setMatchCaseState), []);

  function reload() {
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

  function scheduleLiveSearch(next: string) {
    clearLiveTimer();
    liveTimerRef.current = setTimeout(() => {
      liveTimerRef.current = null;
      if (next !== query) {
        applySearch(next);
      }
    }, LIVE_SEARCH_DELAY_MS);
  }

  function updateQueryInput(next: string) {
    setQueryInput(next);
    if (liveSearch) {
      scheduleLiveSearch(next);
    }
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
    if (queryInput !== query) {
      scheduleLiveSearch(queryInput);
    }
  }

  function toggleSemanticSearch() {
    if (retrieval?.available !== true) {
      return;
    }
    const next = !semanticSearch;
    setSemanticSearch(next);
    saveSemanticSearch(next);
    if (next) {
      void refreshRetrieval();
    }
    setOffset(0);
    setSelected([]);
    showMessage(null);
    anchorRef.current = null;
    setFocusedCardId(null);
    setRowMenu(null);
  }

  async function indexNow() {
    if (indexing) {
      return;
    }
    setIndexing(true);
    setError(null);
    try {
      let remaining = Math.max(1, retrieval?.total ?? 1);
      while (remaining > 0) {
        const batch = await client.indexRetrievalBatch(100);
        setRetrieval((current) =>
          current
            ? {
                ...current,
                indexed: batch.indexed,
                total: batch.total,
                coverage:
                  batch.total > 0 ? batch.indexed / batch.total : 1,
              }
            : current,
        );
        remaining = batch.remaining;
        if (batch.processed <= 0) {
          break;
        }
      }
      await refreshRetrieval();
      setRefreshToken((value) => value + 1);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not index the library.",
      );
    } finally {
      setIndexing(false);
    }
  }

  function applySearch(next: string) {
    clearLiveTimer();
    setQuery(next);
    setQueryInput(next);
    setOffset(0);
    setSelected([]);
    showMessage(null);
    anchorRef.current = null;
    setFocusedCardId(null);
    setRowMenu(null);
  }

  // The shell can open Browse from the Decks sidebar (Browser action or a
  // Today row). It either hands the request to this already-mounted panel or
  // leaves a pending intent for the mount effect.
  const applySearchRef = useRef(applySearch);
  applySearchRef.current = applySearch;

  useEffect(() => {
    const applyIntent = (intent: BrowseSearchIntent) => {
      if (intent.query !== undefined) {
        if (semanticActiveRef.current) {
          setSemanticSearch(false);
          saveSemanticSearch(false);
        }
        applySearchRef.current(intent.query);
      }
      if (intent.focusSearch) {
        window.requestAnimationFrame(() =>
          searchInputRef.current?.focus(),
        );
      }
    };
    const pending = takePendingBrowseSearchIntent();
    if (pending) {
      applyIntent(pending);
    }
    return events.on("browse.searchIntent", applyIntent);
  }, [events]);

  function applyFilter(term: string, event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    if (semanticActive) {
      return;
    }
    applySearch(mergeFilter(query, term, filterModeFor(event)));
  }

  const sidebarNeedle = sidebarSearch.trim().toLowerCase();
  const matchesSidebar = (label: string) =>
    sidebarNeedle === "" || label.toLowerCase().includes(sidebarNeedle);
  const visibleSavedSearches = savedSearches.filter((search) =>
    matchesSidebar(search.name),
  );
  const visibleToday = TODAY_SEARCHES.filter((entry) =>
    matchesSidebar(entry.label),
  );
  const visibleFlags = FLAG_SEARCHES.filter((entry) =>
    matchesSidebar(entry.label),
  );
  const visibleStates = CARD_STATES.filter((entry) =>
    matchesSidebar(entry.label),
  );
  const visibleDecks = deckPaths.filter((deck) => matchesSidebar(deck.path));
  const visibleNoteTypes = noteTypes.filter((noteType) =>
    matchesSidebar(noteType.name),
  );
  const visibleTags = tags.filter((tag) => matchesSidebar(tag.name));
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
  const tagTree = useMemo(
    () => buildTagTree(visibleTags.slice(0, 300)),
    [visibleTags],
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
              active={!semanticActive && query === term}
              disabled={semanticActive}
              highlight={
                revealing && node.path.toLowerCase().includes(sidebarReveal)
              }
              nearToggle
              onClick={(event) => applyFilter(term, event)}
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

  /** Nested tag tree: `Parent::Child` tags indent under their prefix. */
  function renderTagNodes(nodes: TagTreeNode[], depth: number): ReactNode {
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const collapsed =
        collapsedTags.has(node.path) && !revealOpenPaths.has(node.path);
      const term = tagSearch(node.path);
      // Synthetic parents are not real tags and cannot be drop targets.
      const tagName = tagNames.has(node.path) ? node.path : null;
      const dropKey = tagName === null ? null : `tag:${tagName}`;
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
            {...(tagName === null
              ? {}
              : {
                  "data-tag-path": tagName,
                  onDragOver: (event: ReactDragEvent<HTMLDivElement>) =>
                    dragOverCardTarget(`tag:${tagName}`, event),
                  onDragLeave: (event: ReactDragEvent<HTMLDivElement>) =>
                    leaveCardTarget(`tag:${tagName}`, event),
                  onDrop: (event: ReactDragEvent<HTMLDivElement>) =>
                    dropCardsOnTag(tagName, event),
                })}
          >
            {hasChildren ? (
              <button
                type="button"
                className={styles.tagToggle}
                aria-label={`${collapsed ? "Expand" : "Collapse"} ${node.path}`}
                aria-expanded={!collapsed}
                onClick={() => toggleTagNode(node.path)}
              >
                {collapsed ? "▸" : "▾"}
              </button>
            ) : (
              <span className={styles.tagToggleSpacer} aria-hidden="true" />
            )}
            <FilterButton
              label={`${node.segment} (${node.total})`}
              query={term}
              active={!semanticActive && query === term}
              disabled={semanticActive}
              highlight={
                revealing && node.path.toLowerCase().includes(sidebarReveal)
              }
              nearToggle
              onClick={(event) => applyFilter(term, event)}
            />
          </div>
          {hasChildren && !collapsed
            ? renderTagNodes(node.children, depth + 1)
            : null}
        </div>
      );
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
          return (
            <FilterButton
              key={entry.query}
              label={`${entry.label}${countSuffix(
                counts?.flags[entry.query.slice(5)],
              )}`}
              query={entry.query}
              active={!semanticActive && query === entry.query}
              disabled={semanticActive}
              highlight={revealing}
              dot={
                entry.query === "flag:0" ? undefined : flagColor(flag)
              }
              dataFlag={flag}
              dropActive={cardDrop === dropKey}
              onDragOver={(event) => dragOverCardTarget(dropKey, event)}
              onDragLeave={(event) => leaveCardTarget(dropKey, event)}
              onDrop={(event) => dropCardsOnFlag(flag, event)}
              onClick={(event) => applyFilter(entry.query, event)}
            />
          );
        });
      case "state":
        return visibleStates.map((entry) => (
          <FilterButton
            key={entry.query}
            label={`${entry.label}${countSuffix(counts?.states[entry.countKey])}`}
            query={entry.query}
            active={!semanticActive && query === entry.query}
            disabled={semanticActive}
            highlight={revealing}
            dot={entry.dot}
            onClick={(event) => applyFilter(entry.query, event)}
          />
        ));
      case "decks":
        return renderDeckNodes(deckTree, 0);
      case "noteTypes":
        return visibleNoteTypes.map((noteType) => (
          <FilterButton
            key={noteType.key}
            label={`${noteType.name}${countSuffix(
              counts?.note_types[noteType.name],
            )}`}
            query={noteTypeSearch(noteType.name)}
            active={!semanticActive && query === noteTypeSearch(noteType.name)}
            disabled={semanticActive}
            highlight={revealing}
            onClick={(event) =>
              applyFilter(noteTypeSearch(noteType.name), event)
            }
          />
        ));
      case "tags":
        return (
          <>
            {renderTagNodes(tagTree, 0)}
            {tags.length === 0 ? (
              <p className={styles.filterEmpty}>No tags yet.</p>
            ) : null}
          </>
        );
    }
  }

  /** True when a committed sidebar search has a match in this section. */
  function sectionHasReveal(id: SidebarSectionId): boolean {
    if (!revealing) {
      return false;
    }
    switch (id) {
      case "flags":
        return visibleFlags.length > 0;
      case "state":
        return visibleStates.length > 0;
      case "decks":
        return visibleDecks.length > 0;
      case "noteTypes":
        return visibleNoteTypes.length > 0;
      case "tags":
        return visibleTags.length > 0;
    }
  }

  function toggleSort(column: BrowseColumn) {
    if (!column.sort) {
      return;
    }
    const next = column.sort as BrowserSort;
    if (sort === next) {
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSort(next);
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

  function focusRow(cardId: string) {
    rowRefs.current.get(cardId)?.focus({ preventScroll: true });
  }

  function selectRow(
    row: BrowserRowOut,
    mode: "single" | "toggle" | "range",
    options: { deferEditor?: boolean; focus?: boolean } = {},
  ) {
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
    const head =
      wrap.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const focused = focusedCardId
      ? rowRefs.current.get(focusedCardId)
      : undefined;
    const first = focused ?? rowRefs.current.values().next().value;
    const rowHeight = first?.getBoundingClientRect().height ?? 0;
    return pageStep(wrap.clientHeight - head, rowHeight);
  }

  function rowContextMenu(event: ReactMouseEvent, row: BrowserRowOut) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (selected.includes(row.card_id)) {
      setFocusedCardId(row.card_id);
      setEditorTarget(row.note_id);
      anchorRef.current = row.card_id;
    } else {
      selectRow(row, "single");
    }
    setRowMenu({ x: event.clientX, y: event.clientY, cardId: row.card_id });
  }

  function openRowMenuAtFocusedRow() {
    const items = page?.items ?? [];
    const row =
      items.find((item) => item.card_id === focusedCardId) ?? items[0];
    if (!row) {
      return;
    }
    setFocusedCardId(row.card_id);
    const rect = rowRefs.current.get(row.card_id)?.getBoundingClientRect();
    setRowMenu({
      x: rect ? rect.left + 24 : window.innerWidth / 2,
      y: rect ? rect.bottom : window.innerHeight / 2,
      cardId: row.card_id,
    });
  }

  /** `action` is internal: the menu closed because one of its items ran. */
  function closeRowMenu(reason: RowMenuCloseReason | "action") {
    const cardId = rowMenu?.cardId ?? null;
    setRowMenu(null);
    if ((reason === "escape" || reason === "action") && cardId !== null) {
      window.requestAnimationFrame(() => focusRow(cardId));
    }
  }

  function handleTableKeyDown(event: ReactKeyboardEvent<HTMLTableElement>) {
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
      setSelected(ids);
      anchorRef.current = ids[0] ?? null;
      // Keep the DOM-focused row: selecting all must not move the caret.
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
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
      if (selected.length > 0 && !busy) {
        event.preventDefault();
        void deleteNotes();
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
    rowRefs.current.get(focusedCardId)?.scrollIntoView({ block: "nearest" });
  }, [focusedCardId]);

  useEffect(() => {
    return () => {
      if (editorTimerRef.current) {
        clearTimeout(editorTimerRef.current);
        editorTimerRef.current = null;
      }
    };
  }, []);

  function toggleColumn(id: BrowseColumnId) {
    const next = columns.includes(id)
      ? columns.filter((column) => column !== id)
      : [...columns, id];
    const normalized = next.length === 0 ? [...DEFAULT_VISIBLE_COLUMNS] : next;
    setColumns(normalized);
    saveVisibleColumns(normalized);
  }

  function saveSearch() {
    const name = saveName.trim();
    if (name === "") {
      return;
    }
    const next = addSavedSearch(savedSearches, name, query);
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

  const selectedRows = useMemo(
    () => (page?.items ?? []).filter((row) => selected.includes(row.card_id)),
    [page, selected],
  );
  const selectedNoteIds = useMemo(
    () => [...new Set(selectedRows.map((row) => row.note_id))],
    [selectedRows],
  );
  const activeRow = selectedRows[0] ?? null;
  const allSelected = (page?.items.length ?? 0) > 0 && selected.length === page?.items.length;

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
      busy,
    }),
    [selectedRows, selectedNoteIds, busy],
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
      for (const row of selectedRows) {
        if (action === "suspend") {
          await client.suspendCard(row.card_id);
        } else if (action === "unsuspend") {
          await client.unsuspendCard(row.card_id);
        } else if (action === "bury") {
          await client.buryCard(row.card_id);
        } else {
          await client.unburyCard(row.card_id);
        }
      }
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
      for (const row of selectedRows) {
        await client.setCardFlag(row.card_id, { flag });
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
      !window.confirm(
        `Reset ${count} card${count === 1 ? "" : "s"}? Their scheduling progress is cleared.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (const row of selectedRows) {
        await client.resetCard(row.card_id);
      }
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

  async function setSelectedDueDate(body: CardDueDate) {
    if (selectedRows.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (const row of selectedRows) {
        await client.setCardDueDate(row.card_id, body);
      }
      showMessage(
        `Due date set on ${selectedRows.length} card${selectedRows.length === 1 ? "" : "s"}.`,
      );
      events.emit("cards.changed", {});
      reload();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not set the due date.",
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
      for (const noteId of selectedNoteIds) {
        await client.setNoteMarked(noteId, { marked });
      }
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
        priority: note.cards[0]?.priority ?? 3,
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

  function requestAssistant() {
    const hasSelection = selectedNoteIds.length > 0;
    const countLabel = `${selectedNoteIds.length} selected card${
      selectedNoteIds.length === 1 ? "" : "s"
    }`;
    events.emit("assistant.openRequested", {
      prompt: hasSelection
        ? `I selected ${selectedNoteIds.length} card${
            selectedNoteIds.length === 1 ? "" : "s"
          }${
            query ? ` with the search "${query}"` : ""
          }. Explain the key ideas, point out gaps or duplicates, and suggest clearer wording or tags where useful.`
        : `I'm looking at the Browse filter "${query}". Review the matching notes, suggest tags, and point out gaps or duplicates.`,
      context: {
        kind: "browse_selection",
        noteIds: selectedNoteIds,
        query,
        label: hasSelection ? countLabel : `Filter: ${query}`,
      },
    });
  }

  function requestRelated() {
    events.emit("retrieval.relatedRequested", {
      noteId: selectedNoteIds[0] ?? null,
    });
  }

  function requestBulk() {
    events.emit("assistant.bulkRequested", {
      noteIds: selectedNoteIds,
      query: selectedNoteIds.length > 0 ? "" : query,
    });
  }

  /**
   * Studies the selected rows as a bounded filtered set. The set is real
   * session state; `session.started` makes the shell focus Review, which then
   * serves the block (ADR 0045). Suspended and buried cards are skipped by the
   * backend, so a selection made only of those reports an empty set.
   */
  async function reviewSelection() {
    if (busy || selectedRows.length === 0) {
      return;
    }
    const cardIds = [...new Set(selectedRows.map((row) => row.card_id))];
    setBusy(true);
    setError(null);
    try {
      const state = await client.startSession({
        filtered: true,
        allow_ahead: false,
        start_ahead: false,
        ahead_horizon_days: 1,
        ahead_target_count: null,
        scope: {
          deck_ids: [],
          include_subdecks: false,
          tag: null,
          group_id: null,
          card_ids: cardIds,
          include_new: true,
        },
      });
      showMessage(
        `Reviewing ${cardIds.length} selected card${cardIds.length === 1 ? "" : "s"} as a set.`,
      );
      events.emit("session.started", { sessionId: state.session.session_id });
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not start the review.";
      setError(
        message.includes("empty_session")
          ? "This selection has no reviewable cards; suspended and buried cards are skipped."
          : message,
      );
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
        void reviewSelection();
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
      case "suspend":
      case "unsuspend":
      case "bury":
      case "unbury":
        void runCardAction(id);
        return;
      case "reset":
        void resetSelectedCards();
        return;
      case "due":
        setDueDialog({ days: "3", date: "" });
        return;
      case "info":
        if (menuRow) {
          setCardInfo(menuRow);
        }
        return;
      case "mark":
        void toggleSelectedMarked();
        return;
      case "copy":
        void copySelectedNote();
        return;
      case "export-json":
        void exportSelection("json");
        return;
      case "export-csv-full":
        void exportSelection("csv_full");
        return;
      case "export-csv-simple":
        void exportSelection("csv_simple");
        return;
      case "related":
        requestRelated();
        return;
      case "assistant":
        requestAssistant();
        return;
      case "delete":
        void deleteNotes();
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
    const payload = dragPayloadForRow(row, selectedRows);
    cardDragRef.current = payload;
    event.dataTransfer.effectAllowed = "copyMove";
    writeCardDrag(event.dataTransfer, payload);
  }

  function endCardDrag() {
    cardDragRef.current = null;
    setCardDrop(null);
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
    const request = inverseRequest(action);
    if (request.kind === "flag") {
      await client.restoreCardFlags(request.body);
    } else if (request.kind === "deck") {
      await client.restoreNotesDeck(request.body);
    } else {
      await client.removeTagsFromNotes(request.body);
    }
  }

  async function performForward(
    action: DragAction,
  ): Promise<DragAction | null> {
    const request = forwardRequest(action);
    if (request.kind === "flag") {
      if (action.kind !== "flag") {
        return null;
      }
      const result = await client.setCardFlags(request.body);
      return flagActionFrom(action.flag, action.flagLabel, result.changes);
    }
    if (request.kind === "deck") {
      if (action.kind !== "deck") {
        return null;
      }
      const result = await client.moveNotesToDeck(request.body);
      return deckActionFrom(action.deckId, action.deckPath, result.changes);
    }
    if (action.kind !== "tag") {
      return null;
    }
    const result = await client.addTagsToNotes(request.body);
    return tagActionFrom(action.tags, result.changes);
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
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat) {
      return;
    }
    if (event.nativeEvent.isComposing) {
      return;
    }
    const target = event.target as Element | null;
    if (
      target?.closest(
        "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [data-testid='browser-edit-card'], [data-testid='notes-panel']",
      )
    ) {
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

  function dropCardsOnFlag(flag: number, event: ReactDragEvent<HTMLElement>) {
    const payload = droppedCards(event);
    if (payload === null || busy) {
      return;
    }
    const plan = planFlagDrop(page?.items ?? [], payload, flag);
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
          const result = await client.setCardFlags({
            card_ids: plan.cardIds,
            flag,
          });
          return {
            text: `Flag set on ${result.cards} card${result.cards === 1 ? "" : "s"}.`,
            action: flagActionFrom(flag, flagLabel, result.changes),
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
    const plan = planDeckDrop(page?.items ?? [], payload, deckId);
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
          const result = await client.moveNotesToDeck({
            note_ids: plan.noteIds,
            deck_id: deckId,
          });
          return {
            text:
              result.notes === 0
                ? `These notes are already in ${deckPath}.`
                : `Moved ${result.notes} note${result.notes === 1 ? "" : "s"} to ${deckPath}.`,
            action: deckActionFrom(deckId, deckPath, result.changes),
          };
        }),
    });
  }

  function dropCardsOnTag(tag: string, event: ReactDragEvent<HTMLElement>) {
    const payload = droppedCards(event);
    if (payload === null || busy) {
      return;
    }
    const plan = planTagDrop(page?.items ?? [], payload, tag);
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
          const result = await client.addTagsToNotes({
            note_ids: plan.noteIds,
            tags: [tag],
          });
          return {
            text:
              result.notes === 0
                ? `Every selected note already has “${tag}”.`
                : `Added “${tag}” to ${result.notes} note${result.notes === 1 ? "" : "s"}.`,
            action: tagActionFrom([tag], result.changes),
          };
        }),
    });
  }

  async function exportSelection(format: ExportFormat) {
    if (selectedNoteIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    showMessage(null);
    try {
      if (format === "json") {
        const payload = await client.exportJson({
          scope: { kind: "notes", note_ids: selectedNoteIds },
        });
        downloadText(
          "fsrs-cards-selection.json",
          JSON.stringify(payload, null, 2),
          "application/json",
        );
      } else {
        const simple = format === "csv_simple";
        const csv = await client.exportCsv({
          scope: { kind: "notes", note_ids: selectedNoteIds },
          format: simple ? "simple" : "full",
        });
        downloadText(
          simple
            ? "fsrs-cards-selection-simple.csv"
            : "fsrs-cards-selection.csv",
          csv,
          "text/csv",
        );
      }
      showMessage(
        `Exported ${selectedNoteIds.length} note${selectedNoteIds.length === 1 ? "" : "s"}.`,
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not export the notes.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteNotes() {
    const noteIds = [...new Set(selectedRows.map((row) => row.note_id))];
    if (noteIds.length === 0) {
      return;
    }
    if (
      !window.confirm(
        `Delete ${noteIds.length} note${noteIds.length === 1 ? "" : "s"} and all of their cards?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    showMessage(null);
    try {
      for (const noteId of noteIds) {
        await client.deleteNote(noteId);
        events.emit("note.deleted", { noteId });
      }
      showMessage(
        `${noteIds.length} note${noteIds.length === 1 ? "" : "s"} deleted.`,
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

  function updateEditorPane(patch: Partial<EditorPanePrefs>) {
    setEditorPane((current) => {
      const next = { ...current, ...patch };
      saveEditorPane(next);
      return next;
    });
  }

  function openEditorWindow() {
    editorPaneWasOpenRef.current = editorPane.open;
    setEditorWindowOpen(true);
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
  }

  function revealEditor(row: BrowserRowOut | null = activeRow) {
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

  const editorNode = (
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
            noteId={editingNew ? null : editorNoteId}
            previewPosition={editorPane.dock === "right" ? "bottom" : "side"}
            paneMode={editorPaneMode}
            onPaneModeToggle={() =>
              setEditorPaneMode((current) =>
                current === "split" ? "editor" : "split",
              )
            }
            hidePaneToggle
            onClose={() => updateEditorPane({ open: false })}
            browserControls={{
              dock: editorPane.dock,
              onToggleDock: () =>
                updateEditorPane({
                  dock: editorPane.dock === "bottom" ? "right" : "bottom",
                }),
              onHide: () => updateEditorPane({ open: false }),
              onFloat: openEditorWindow,
            }}
          />
        </div>
      </div>
    </>
  );

  const start = page === null || page.total === 0 ? 0 : offset + 1;
  const end = page === null ? 0 : Math.min(offset + page.items.length, page.total);
  const dueDays = dueDialog === null ? 0 : Number(dueDialog.days);
  const dueValid =
    dueDialog !== null &&
    (dueDialog.date !== "" ||
      (dueDialog.days.trim() !== "" &&
        Number.isInteger(dueDays) &&
        dueDays >= 0));

  return (
    <section
      className={styles.panel}
      data-testid="browse-panel"
      aria-label={instance.title}
      onKeyDown={onPanelKeyDown}
    >
      <div className={styles.toolbar}>
        <form
          className={styles.searchForm}
          onSubmit={(event) => {
            event.preventDefault();
            applySearch(queryInput);
          }}
        >
          <input
            ref={searchInputRef}
            className={styles.searchInput}
            type="search"
            aria-label="Search cards"
            placeholder={
              semanticActive
                ? "Describe what you're looking for…"
                : "Search cards — try deck:Default, tag:geo, is:due"
            }
            value={queryInput}
            onChange={(event) => updateQueryInput(event.target.value)}
          />
          <button
            className={styles.searchButton}
            type="submit"
            title="Search now (Enter)"
          >
            Search
          </button>
          <button
            type="button"
            className={styles.textButton}
            aria-pressed={matchCase}
            aria-label="Match case"
            title={
              matchCase
                ? "Match case on: text is matched exactly"
                : "Match case off: text is matched ignoring case"
            }
            data-testid="browse-match-case"
            onClick={toggleMatchCase}
          >
            Aa
          </button>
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
            aria-pressed={semanticActive}
            aria-label="Semantic search"
            title={
              retrieval?.available
                ? "Semantic search: match notes by meaning"
                : "Semantic search is unavailable"
            }
            data-testid="browse-semantic"
            disabled={retrieval?.available !== true}
            onClick={toggleSemanticSearch}
          >
            <SparkleIcon />
          </button>
          <button
            type="button"
            className={styles.textButton}
            title="Clear the search"
            onClick={() => applySearch("")}
            disabled={query === "" && queryInput === ""}
          >
            Clear
          </button>
        </form>
        <HelpButton
          topic="browse"
          subject="Browse"
          hint="Search syntax: deck:, note:, tag:, is:, flag:, added:, due:, prop: and plain words. The sparkle icon searches by meaning."
        />
        <span className={styles.spacer} />
        <div
          className={styles.historyGroup}
          role="group"
          aria-label="Drag history"
        >
          <button
            type="button"
            className={styles.historyButton}
            data-testid="browse-undo"
            aria-label="Undo drag change"
            title={
              peekUndo(history)
                ? `Undo: ${peekUndo(history)?.label} (Ctrl+Z)`
                : "Nothing to undo"
            }
            disabled={
              history.undo.length === 0 || busy || pendingDrop !== null
            }
            onClick={undoLast}
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className={styles.historyButton}
            data-testid="browse-redo"
            aria-label="Redo drag change"
            title={
              peekRedo(history)
                ? `Redo: ${peekRedo(history)?.label} (Ctrl+Shift+Z)`
                : "Nothing to redo"
            }
            disabled={
              history.redo.length === 0 || busy || pendingDrop !== null
            }
            onClick={redoLast}
          >
            <RedoIcon />
          </button>
        </div>
        <span className={styles.cardCount}>
          {page === null
            ? loading
              ? "Searching…"
              : "0 cards"
            : `${page.total} card${page.total === 1 ? "" : "s"}`}
        </span>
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
              updateEditorPane({ open: false });
            } else {
              revealEditor();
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
        <div className={styles.columnsWrap} ref={columnsRef}>
          <button
            type="button"
            className={styles.textButton}
            aria-haspopup="menu"
            aria-expanded={columnsOpen}
            onClick={() => setColumnsOpen((open) => !open)}
          >
            Columns ▾
          </button>
          {columnsOpen ? (
            <div className={styles.columnsMenu} role="menu">
              {BROWSE_COLUMNS.map((column) => (
                <label key={column.id} className={styles.columnsItem}>
                  <input
                    type="checkbox"
                    checked={columns.includes(column.id)}
                    disabled={column.required}
                    onChange={() => toggleColumn(column.id)}
                  />
                  {column.label}
                </label>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className={styles.textButton}
          title={
            semanticActive
              ? "Save search is available in keyword mode"
              : undefined
          }
          disabled={semanticActive}
          onClick={() => setSaveOpen(true)}
        >
          Save search…
        </button>
      </div>

      {showSemanticIndex && retrieval ? (
        <div className={styles.semanticBar} data-testid="browse-semantic-index">
          <span>
            Semantic index: {retrieval.indexed}/{retrieval.total}
          </span>
          <button
            type="button"
            className={styles.indexButton}
            disabled={indexing}
            onClick={() => void indexNow()}
          >
            {indexing ? "Indexing…" : "Index now"}
          </button>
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

      <div className={styles.body}>
        <aside
          className={styles.filters}
          aria-label="Browse filters"
          ref={filtersRef}
        >
          <input
            className={styles.sidebarSearch}
            type="search"
            aria-label="Filter sidebar"
            placeholder="Filter…"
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
          {semanticActive ? (
            <p className={styles.filterNote}>
              Filters are off while semantic search is on.
            </p>
          ) : null}
          <FilterSection
            title="Saved Searches"
            defaultOpen
            forceOpen={revealing && visibleSavedSearches.length > 0}
          >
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
                  title={
                    semanticActive
                      ? "Save search is available in keyword mode"
                      : "Save the current search with a name"
                  }
                  disabled={semanticActive}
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
                    active={!semanticActive && query === search.query}
                    disabled={semanticActive}
                    highlight={revealing}
                    onClick={(event) => applyFilter(search.query, event)}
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
                title={
                  semanticActive
                    ? "Save search is available in keyword mode"
                    : "Save the current search with a name"
                }
                disabled={semanticActive}
                onClick={() => setSaveOpen(true)}
              >
                <span aria-hidden="true">＋</span> Save current search…
              </button>
            ) : null}
          </FilterSection>

          <FilterSection
            title="Today"
            defaultOpen
            forceOpen={revealing && visibleToday.length > 0}
          >
            {visibleToday.map((entry) => (
              <FilterButton
                key={entry.query}
                label={`${entry.label}${countSuffix(counts?.today[entry.countKey])}`}
                query={entry.query}
                active={!semanticActive && query === entry.query}
                disabled={semanticActive}
                highlight={revealing}
                onClick={(event) => applyFilter(entry.query, event)}
              />
            ))}
          </FilterSection>

          {sectionOrder.map((id) => (
            <FilterSection
              key={id}
              title={SECTION_META[id].title}
              defaultOpen={SECTION_META[id].defaultOpen}
              forceOpen={sectionHasReveal(id)}
              drag={{
                dragging: draggingSection === id,
                dropPosition:
                  sectionDrop?.id === id ? sectionDrop.position : null,
                onDragStart: (event) => startSectionDrag(id, event),
                onDragOver: (event) => dragOverSection(id, event),
                onDragLeave: (event) => leaveSection(id, event),
                onDrop: (event) => dropSection(id, event),
                onDragEnd: endSectionDrag,
                onMove: (delta) => moveSectionBy(id, delta),
              }}
            >
              {renderSectionBody(id)}
            </FilterSection>
          ))}
        </aside>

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
          <div className={styles.tableWrap} ref={tableWrapRef}>
            <table
              className={styles.table}
              role="grid"
              aria-label="Cards"
              aria-busy={loading}
              aria-multiselectable="true"
              onKeyDown={handleTableKeyDown}
            >
              <thead>
                <tr role="row">
                  {shownColumns.map((column) => (
                    <th
                      key={column.id}
                      role="columnheader"
                      className={column.numeric ? styles.numeric : undefined}
                      aria-sort={
                        column.sort === sort
                          ? direction === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <button
                        type="button"
                        className={styles.headerButton}
                        onClick={() => toggleSort(column)}
                      >
                        {column.label}
                        {column.sort === sort
                          ? direction === "asc"
                            ? " ▲"
                            : " ▼"
                          : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(page?.items ?? []).map((row) => (
                  <tr
                    key={row.card_id}
                    role="row"
                    ref={(node) => {
                      if (node) {
                        rowRefs.current.set(row.card_id, node);
                      } else {
                        rowRefs.current.delete(row.card_id);
                      }
                    }}
                    className={
                      selected.includes(row.card_id)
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
                    aria-selected={selected.includes(row.card_id)}
                    data-card-id={row.card_id}
                    draggable={!busy}
                    tabIndex={row.card_id === rovingCardId ? 0 : -1}
                    onFocus={(event) => {
                      if (event.target === event.currentTarget) {
                        setFocusedCardId(row.card_id);
                      }
                    }}
                    onClick={(event) => rowClick(event, row)}
                    onDoubleClick={() => revealEditor(row)}
                    onContextMenu={(event) => rowContextMenu(event, row)}
                    onDragStart={(event) => startCardDrag(event, row)}
                    onDragEnd={endCardDrag}
                  >
                    {shownColumns.map((column) => (
                      <td
                        key={column.id}
                        role="gridcell"
                        className={column.numeric ? styles.numeric : undefined}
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
                        ) : (
                          cellText(row, column.id)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && (page?.items.length ?? 0) === 0 ? (
              <div className={styles.empty}>
                <p>No cards match this search.</p>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => applySearch("")}
                >
                  Clear search
                </button>
              </div>
            ) : null}
          </div>

          <div className={styles.selectionBar} data-testid="browse-selection">
            <span>
              {selected.length} of {page?.total ?? 0} card
              {page?.total === 1 ? "" : "s"} selected
            </span>
            <button
              type="button"
              className={styles.textButton}
              disabled={(page?.items.length ?? 0) === 0}
              onClick={() => {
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
              {allSelected ? "Select none" : "Select all"}
            </button>
            <span className={styles.spacer} />
            <button
              type="button"
              className={styles.action}
              disabled={
                (selectedNoteIds.length === 0 && query.trim() === "") || busy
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
                (selectedNoteIds.length === 0 && query.trim() === "") || busy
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
              onExport={(format) => void exportSelection(format)}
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
              onClick={() => void deleteNotes()}
            >
              Delete
            </button>
          </div>

          {(page?.total ?? 0) > PAGE_SIZE ? (
          <div className={styles.pager}>
            <span>
              {start}–{end} of {page?.total ?? 0}
            </span>
            <button
              type="button"
              className={styles.textButton}
              disabled={offset === 0}
              onClick={() => {
                setOffset(Math.max(0, offset - PAGE_SIZE));
                setSelected([]);
                anchorRef.current = null;
                setFocusedCardId(null);
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className={styles.textButton}
              disabled={(page?.total ?? 0) <= offset + PAGE_SIZE}
              onClick={() => {
                setOffset(offset + PAGE_SIZE);
                setSelected([]);
                anchorRef.current = null;
                setFocusedCardId(null);
              }}
            >
              Next
            </button>
          </div>
          ) : null}
            </div>
            {editorPane.open ? editorNode : null}
          </div>
        </div>
      </div>

      {editorWindowOpen ? (
        <EditorWindow
          noteId={editingNew ? null : editorNoteId}
          onClose={closeEditorWindow}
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
        />
      ) : null}

      {dueDialog ? (
        <div
          className={styles.modalBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setDueDialog(null);
            }
          }}
        >
          <form
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label="Set due date"
            onSubmit={(event) => {
              event.preventDefault();
              if (!dueValid || dueDialog === null) {
                return;
              }
              if (dueDialog.date !== "") {
                void setSelectedDueDate({ date: dueDialog.date });
              } else {
                void setSelectedDueDate({ days: dueDays });
              }
              setDueDialog(null);
            }}
          >
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Set due date</h2>
              <button
                type="button"
                className={styles.removeSaved}
                aria-label="Close set due date"
                onClick={() => setDueDialog(null)}
              >
                ×
              </button>
            </div>
            <p className={styles.modalHint}>
              Applies to {selectedRows.length} selected non-new card
              {selectedRows.length === 1 ? "" : "s"}. New cards keep their
              introduction order.
            </p>
            <label className={styles.modalLabel} htmlFor="browse-due-days">
              In days
            </label>
            <input
              id="browse-due-days"
              className={styles.modalInput}
              type="number"
              min={0}
              value={dueDialog.days}
              onChange={(event) =>
                setDueDialog((current) =>
                  current === null
                    ? current
                    : { days: event.target.value, date: "" },
                )
              }
              autoFocus
            />
            <label className={styles.modalLabel} htmlFor="browse-due-date">
              Or on a date
            </label>
            <input
              id="browse-due-date"
              className={styles.modalInput}
              type="date"
              value={dueDialog.date}
              onChange={(event) =>
                setDueDialog((current) =>
                  current === null
                    ? current
                    : { days: "", date: event.target.value },
                )
              }
            />
            <div className={styles.modalActions}>
              <button
                type="submit"
                className={styles.searchButton}
                disabled={!dueValid}
              >
                Apply
              </button>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setDueDialog(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {cardInfo ? (
        <BrowseCardInfoDialog
          row={cardInfo}
          onClose={() => setCardInfo(null)}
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
              Current search: <code>{query === "" ? "(all cards)" : query}</code>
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
        <div
          className={styles.modalBackdrop}
          data-testid="browse-drag-confirm"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setPendingDrop(null);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setPendingDrop(null);
            }
          }}
        >
          <div
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="browse-drag-confirm-title"
          >
            <div className={styles.modalHeader}>
              <h2
                id="browse-drag-confirm-title"
                className={styles.modalTitle}
              >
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
                onClick={() => setPendingDrop(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.searchButton}
                autoFocus
                onClick={() => {
                  const request = pendingDrop;
                  setPendingDrop(null);
                  void request.run();
                }}
              >
                {pendingDrop.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface DeckTreeNode {
  segment: string;
  path: string;
  children: DeckTreeNode[];
}

/** Build a `Parent::Child` tree from deck paths. */
function buildDeckTree(paths: string[]): DeckTreeNode[] {
  const roots: DeckTreeNode[] = [];
  for (const path of paths) {
    let level = roots;
    let prefix = "";
    path.split("::").forEach((segment, index) => {
      prefix = index === 0 ? segment : `${prefix}::${segment}`;
      let node = level.find((candidate) => candidate.segment === segment);
      if (!node) {
        node = { segment, path: prefix, children: [] };
        level.push(node);
        level.sort((left, right) => left.segment.localeCompare(right.segment));
      }
      level = node.children;
    });
  }
  return roots;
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
  const header = section.querySelector<HTMLElement>(":scope > button");
  const rect = (header ?? section).getBoundingClientRect();
  return clientY < rect.top + rect.height / 2 ? "before" : "after";
}

function FilterSection({
  title,
  defaultOpen = false,
  forceOpen = false,
  drag,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  /** Open the section when a committed sidebar search has a match inside. */
  forceOpen?: boolean;
  drag?: SectionDrag;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
    }
  }, [forceOpen]);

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
      <button
        type="button"
        className={styles.filterHeader}
        aria-expanded={open}
        draggable={drag ? true : undefined}
        title={
          drag
            ? "Drag to reorder this section; Alt+↑/↓ moves it"
            : undefined
        }
        onClick={() => setOpen((value) => !value)}
        onDragStart={
          drag ? (event) => drag.onDragStart(event) : undefined
        }
        onDragEnd={drag?.onDragEnd}
        onKeyDown={(event) => {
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
        }}
      >
        <span className={styles.chevron}>{open ? "▾" : "▸"}</span>
        {title}
        {drag ? (
          <span className={styles.sectionGrip} aria-hidden="true">
            ⠿
          </span>
        ) : null}
      </button>
      {open ? <div className={styles.filterItems}>{children}</div> : null}
    </section>
  );
}

function FilterButton({
  label,
  query,
  active,
  highlight = false,
  dot,
  nearToggle = false,
  disabled = false,
  dataFlag,
  dropActive = false,
  onDragOver,
  onDragLeave,
  onDrop,
  onClick,
}: {
  label: string;
  query: string;
  active: boolean;
  /** Match of a committed sidebar search: deck-selection background. */
  highlight?: boolean;
  dot?: string;
  /** Sits right after a tree toggle, so it needs only a small lead-in. */
  nearToggle?: boolean;
  /** Semantic mode: the row still accepts card drops but never edits the query. */
  disabled?: boolean;
  dataFlag?: number;
  /** A dragged card selection is hovering this flag row. */
  dropActive?: boolean;
  onDragOver?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDragLeave?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDrop?: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className={[
        active ? styles.filterButtonActive : styles.filterButton,
        highlight && !active ? styles.filterButtonHighlight : "",
        dropActive ? styles.filterButtonDrop : "",
        disabled ? styles.filterButtonDisabled : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={active}
      aria-disabled={disabled ? "true" : undefined}
      data-sidebar-match={highlight ? "true" : undefined}
      data-flag={dataFlag}
      title={disabled ? "Filters are off in semantic mode" : query}
      style={nearToggle ? { paddingLeft: 4 } : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onClick}
    >
      {dot ? (
        <span className={styles.dot} style={{ background: dot }} />
      ) : null}
      <span className={styles.filterLabel}>{label}</span>
    </button>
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
