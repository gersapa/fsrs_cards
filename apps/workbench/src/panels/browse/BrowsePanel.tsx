import type {
  BrowserCounts,
  BrowserPageOut,
  BrowserRowOut,
  BrowserSort,
  DeckOut,
  NoteTypeOut,
  TagOut,
} from "@fsrs-cards/api-client";
import {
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
import { ExportMenu, type ExportFormat } from "../../shell/ExportMenu";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { setBrowseSelection } from "../../shell/browseSelection";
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
import { BrowserEditCard } from "./BrowserEditCard";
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

const TODAY_SEARCHES: Array<{ label: string; query: string; countKey: string }> = [
  { label: "Due", query: "is:due", countKey: "due" },
  { label: "Added", query: "added:1", countKey: "added" },
  { label: "Edited", query: "edited:1", countKey: "edited" },
  { label: "Studied", query: "rated:1", countKey: "studied" },
  { label: "Overdue", query: "prop:due<0", countKey: "overdue" },
];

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
  const [sort, setSort] = useState<BrowserSort>("sort_field");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<BrowserPageOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const anchorRef = useRef<string | null>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestGenerationRef = useRef(0);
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
    const generation = ++requestGenerationRef.current;
    setLoading(true);
    client
      .searchBrowserCards({
        query,
        sort,
        direction,
        limit: PAGE_SIZE,
        offset,
      })
      .then((result) => {
        if (!mounted || generation !== requestGenerationRef.current) {
          return;
        }
        setPage(result);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (mounted && generation === requestGenerationRef.current) {
          setPage(null);
          setError(
            caught instanceof Error ? caught.message : "Search failed.",
          );
        }
      })
      .finally(() => {
        if (mounted && generation === requestGenerationRef.current) {
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [client, query, sort, direction, offset, refreshToken]);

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

  function reload() {
    setRefreshToken((value) => value + 1);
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

  function applySearch(next: string) {
    clearLiveTimer();
    setQuery(next);
    setQueryInput(next);
    setOffset(0);
    setSelected([]);
    setMessage(null);
    anchorRef.current = null;
  }

  function applyFilter(term: string, event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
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
      return (
        <div key={node.path}>
          <div
            className={styles.tagNode}
            style={depth === 0 ? undefined : { paddingLeft: depth * 12 }}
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
              active={query === term}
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
      return (
        <div key={node.path}>
          <div
            className={styles.tagNode}
            style={depth === 0 ? undefined : { paddingLeft: depth * 12 }}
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
              active={query === term}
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
        return visibleFlags.map((entry) => (
          <FilterButton
            key={entry.query}
            label={`${entry.label}${countSuffix(
              counts?.flags[entry.query.slice(5)],
            )}`}
            query={entry.query}
            active={query === entry.query}
            highlight={revealing}
            dot={
              entry.query === "flag:0"
                ? undefined
                : flagColor(Number(entry.query.slice(5)))
            }
            onClick={(event) => applyFilter(entry.query, event)}
          />
        ));
      case "state":
        return visibleStates.map((entry) => (
          <FilterButton
            key={entry.query}
            label={`${entry.label}${countSuffix(counts?.states[entry.countKey])}`}
            query={entry.query}
            active={query === entry.query}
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
            active={query === noteTypeSearch(noteType.name)}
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

  function selectRow(row: BrowserRowOut, mode: "single" | "toggle" | "range") {
    setEditorNoteId(row.note_id);
    setEditingNew(false);
    const items = page?.items ?? [];
    if (mode === "range" && anchorRef.current !== null) {
      const from = items.findIndex((item) => item.card_id === anchorRef.current);
      const to = items.findIndex((item) => item.card_id === row.card_id);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        setSelected(items.slice(start, end + 1).map((item) => item.card_id));
        return;
      }
    }
    if (mode === "toggle") {
      setSelected((current) =>
        current.includes(row.card_id)
          ? current.filter((id) => id !== row.card_id)
          : [...current, row.card_id],
      );
      anchorRef.current = row.card_id;
      return;
    }
    setSelected([row.card_id]);
    anchorRef.current = row.card_id;
  }

  function rowClick(event: ReactMouseEvent, row: BrowserRowOut) {
    selectRow(
      row,
      event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "toggle" : "single",
    );
  }

  function rowKeyDown(event: ReactKeyboardEvent, row: BrowserRowOut) {
    if (event.key === "Enter") {
      events.emit("note.editRequested", { noteId: row.note_id });
    } else if (event.key === " ") {
      event.preventDefault();
      selectRow(row, event.ctrlKey || event.metaKey ? "toggle" : "single");
    }
  }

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
      setMessage(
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
      setMessage(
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

  async function exportSelection(format: ExportFormat) {
    if (selectedNoteIds.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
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
      setMessage(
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
    try {
      for (const noteId of noteIds) {
        await client.deleteNote(noteId);
        events.emit("note.deleted", { noteId });
      }
      setMessage(
        `${noteIds.length} note${noteIds.length === 1 ? "" : "s"} deleted.`,
      );
      setSelected([]);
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

  return (
    <section
      className={styles.panel}
      data-testid="browse-panel"
      aria-label={instance.title}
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
            className={styles.searchInput}
            type="search"
            aria-label="Search cards"
            placeholder='Search cards — try deck:Default, tag:geo, is:due'
            value={queryInput}
            onChange={(event) => updateQueryInput(event.target.value)}
          />
          <button className={styles.searchButton} type="submit">
            Search
          </button>
          <button
            type="button"
            className={styles.textButton}
            aria-pressed={liveSearch}
            aria-label="Live search"
            title={
              liveSearch
                ? "Live search on: results update as you type"
                : "Live search off: press Enter to search"
            }
            onClick={toggleLiveSearch}
          >
            Live
          </button>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => applySearch("")}
            disabled={query === "" && queryInput === ""}
          >
            Clear
          </button>
        </form>
        <HelpButton
          topic="browse"
          subject="Browse"
          hint="Search syntax: deck:, note:, tag:, is:, flag:, added:, due:, prop: and plain words."
        />
        <span className={styles.spacer} />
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
          onClick={() => setSaveOpen(true)}
        >
          Save search…
        </button>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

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
                  title="Save the current search with a name"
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
                    active={query === search.query}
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
                title="Save the current search with a name"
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
                active={query === entry.query}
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
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {shownColumns.map((column) => (
                    <th
                      key={column.id}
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
                    tabIndex={0}
                    onClick={(event) => rowClick(event, row)}
                    onDoubleClick={() => revealEditor(row)}
                    onKeyDown={(event) => rowKeyDown(event, row)}
                  >
                    {shownColumns.map((column) => (
                      <td
                        key={column.id}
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
                setSelected(allSelected ? [] : items.map((row) => row.card_id));
              }}
            >
              {allSelected ? "Select none" : "Select all"}
            </button>
            <span className={styles.spacer} />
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

interface TagTreeNode {
  segment: string;
  path: string;
  /** Notes carrying this exact tag. */
  own: number;
  /** This tag plus every descendant tag. */
  total: number;
  children: TagTreeNode[];
}

/** Build a `Parent::Child` tree from the flat tag list. */
function buildTagTree(tags: TagOut[]): TagTreeNode[] {
  const roots: TagTreeNode[] = [];
  for (const tag of tags) {
    let level = roots;
    let path = "";
    const parts = tag.name.split("::");
    parts.forEach((segment, index) => {
      path = index === 0 ? segment : `${path}::${segment}`;
      let node = level.find((candidate) => candidate.segment === segment);
      if (!node) {
        node = { segment, path, own: 0, total: 0, children: [] };
        level.push(node);
        level.sort((left, right) => left.segment.localeCompare(right.segment));
      }
      if (index === parts.length - 1) {
        node.own += tag.note_count;
      }
      level = node.children;
    });
  }
  const accumulate = (node: TagTreeNode): number => {
    node.total =
      node.own + node.children.reduce((sum, child) => sum + accumulate(child), 0);
    return node.total;
  };
  roots.forEach(accumulate);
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
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className={[
        active ? styles.filterButtonActive : styles.filterButton,
        highlight && !active ? styles.filterButtonHighlight : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={active}
      data-sidebar-match={highlight ? "true" : undefined}
      title={query}
      style={nearToggle ? { paddingLeft: 4 } : undefined}
      onClick={onClick}
    >
      {dot ? (
        <span className={styles.dot} style={{ background: dot }} />
      ) : null}
      <span className={styles.filterLabel}>{label}</span>
    </button>
  );
}
