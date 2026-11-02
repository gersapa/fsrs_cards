import type {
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
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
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
import {
  MAX_EDITOR_SIZE,
  MIN_EDITOR_SIZE,
  clampEditorSize,
  loadEditorPane,
  saveEditorPane,
  type EditorPanePrefs,
} from "./editorPane";
import {
  addSavedSearch,
  loadSavedSearches,
  loadVisibleColumns,
  removeSavedSearch,
  saveSavedSearches,
  saveVisibleColumns,
  type SavedSearch,
} from "./savedSearches";
import styles from "./BrowsePanel.module.css";

const PAGE_SIZE = 100;

const TODAY_SEARCHES: Array<{ label: string; query: string }> = [
  { label: "Due", query: "is:due" },
  { label: "Added", query: "added:1" },
  { label: "Edited", query: "edited:1" },
  { label: "Studied", query: "rated:1" },
  { label: "Overdue", query: "prop:due<0" },
];

const CARD_STATES: Array<{ label: string; query: string; dot?: string }> = [
  { label: "New", query: "is:new", dot: "var(--success)" },
  { label: "Learning", query: "is:learn", dot: "var(--warning)" },
  { label: "Review", query: "is:review", dot: "var(--accent)" },
  { label: "Suspended", query: "is:suspended", dot: "var(--text-muted)" },
  { label: "Buried", query: "is:buried", dot: "var(--border-strong)" },
];

const FLAG_SEARCHES: Array<{ label: string; query: string }> = [
  { label: "No flag", query: "flag:0" },
  { label: "Red", query: "flag:1" },
  { label: "Orange", query: "flag:2" },
  { label: "Green", query: "flag:3" },
  { label: "Blue", query: "flag:4" },
  { label: "Pink", query: "flag:5" },
  { label: "Turquoise", query: "flag:6" },
  { label: "Purple", query: "flag:7" },
];

export function BrowsePanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [query, setQuery] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [sort, setSort] = useState<BrowserSort>("sort_field");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<BrowserPageOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const anchorRef = useRef<string | null>(null);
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
  const [collapsedTags, setCollapsedTags] = useState<Set<string>>(new Set());
  const [collapsedDecks, setCollapsedDecks] = useState<Set<string>>(new Set());
  const [editorPane, setEditorPane] = useState<EditorPanePrefs>(() =>
    loadEditorPane(),
  );
  const [editorNoteId, setEditorNoteId] = useState<string | null>(null);
  const [editingNew, setEditingNew] = useState(false);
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
    Promise.all([client.listDecks(), client.listNoteTypes(), client.listTags()])
      .then(([deckList, typeList, tagList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        setTags(tagList);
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
        if (!mounted) {
          return;
        }
        setPage(result);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setPage(null);
          setError(
            caught instanceof Error ? caught.message : "Search failed.",
          );
        }
      })
      .finally(() => {
        if (mounted) {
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

  function reload() {
    setRefreshToken((value) => value + 1);
  }

  function applySearch(next: string) {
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
      const collapsed = collapsedDecks.has(node.path);
      const term = deckSearch(node.path);
      return (
        <div key={node.path}>
          <div className={styles.tagNode}>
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
              label={node.segment}
              query={term}
              active={query === term}
              indent={depth * 12}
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
      const collapsed = collapsedTags.has(node.path);
      const term = tagSearch(node.path);
      return (
        <div key={node.path}>
          <div className={styles.tagNode}>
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
              indent={depth * 12}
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
  const activeRow = selectedRows[0] ?? null;
  const allSelected = (page?.items.length ?? 0) > 0 && selected.length === page?.items.length;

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
            browserControls={{
              open: editorPane.open,
              dock: editorPane.dock,
              onToggleOpen: () => updateEditorPane({ open: !editorPane.open }),
              onToggleDock: () =>
                updateEditorPane({
                  dock: editorPane.dock === "bottom" ? "right" : "bottom",
                }),
              onHide: () => updateEditorPane({ open: false }),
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
            onChange={(event) => setQueryInput(event.target.value)}
          />
          <button className={styles.searchButton} type="submit">
            Search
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
        <aside className={styles.filters} aria-label="Browse filters">
          <input
            className={styles.sidebarSearch}
            type="search"
            aria-label="Filter sidebar"
            placeholder="Filter…"
            value={sidebarSearch}
            onChange={(event) => setSidebarSearch(event.target.value)}
          />
          <FilterSection title="Saved Searches" defaultOpen>
            {visibleSavedSearches.length === 0 ? (
              <p className={styles.filterEmpty}>
                {savedSearches.length === 0
                  ? "No saved searches yet."
                  : "No matches."}
              </p>
            ) : (
              visibleSavedSearches.map((search) => (
                <div key={search.name} className={styles.savedRow}>
                  <FilterButton
                    label={search.name}
                    query={search.query}
                    active={query === search.query}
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
          </FilterSection>

          <FilterSection title="Today" defaultOpen>
            {visibleToday.map((entry) => (
              <FilterButton
                key={entry.query}
                label={entry.label}
                query={entry.query}
                active={query === entry.query}
                onClick={(event) => applyFilter(entry.query, event)}
              />
            ))}
          </FilterSection>

          <FilterSection title="Flags" defaultOpen>
            {visibleFlags.map((entry) => (
              <FilterButton
                key={entry.query}
                label={entry.label}
                query={entry.query}
                active={query === entry.query}
                dot={
                  entry.query === "flag:0"
                    ? undefined
                    : flagColor(Number(entry.query.slice(5)))
                }
                onClick={(event) => applyFilter(entry.query, event)}
              />
            ))}
          </FilterSection>

          <FilterSection title="Card State" defaultOpen>
            {visibleStates.map((entry) => (
              <FilterButton
                key={entry.query}
                label={entry.label}
                query={entry.query}
                active={query === entry.query}
                dot={entry.dot}
                onClick={(event) => applyFilter(entry.query, event)}
              />
            ))}
          </FilterSection>

          <FilterSection title="Decks" defaultOpen>
            {renderDeckNodes(deckTree, 0)}
          </FilterSection>

          <FilterSection title="Note Types" defaultOpen>
            {visibleNoteTypes.map((noteType) => (
              <FilterButton
                key={noteType.key}
                label={noteType.name}
                query={noteTypeSearch(noteType.name)}
                active={query === noteTypeSearch(noteType.name)}
                onClick={(event) =>
                  applyFilter(noteTypeSearch(noteType.name), event)
                }
              />
            ))}
          </FilterSection>

          <FilterSection title="Tags">
            {renderTagNodes(tagTree, 0)}
            {tags.length === 0 ? (
              <p className={styles.filterEmpty}>No tags yet.</p>
            ) : null}
          </FilterSection>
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

function FilterSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={styles.filterSection}>
      <button
        type="button"
        className={styles.filterHeader}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.chevron}>{open ? "▾" : "▸"}</span>
        {title}
      </button>
      {open ? <div className={styles.filterItems}>{children}</div> : null}
    </section>
  );
}

function FilterButton({
  label,
  query,
  active,
  dot,
  indent = 0,
  onClick,
}: {
  label: string;
  query: string;
  active: boolean;
  dot?: string;
  indent?: number;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className={active ? styles.filterButtonActive : styles.filterButton}
      aria-pressed={active}
      title={query}
      style={indent === 0 ? undefined : { paddingLeft: 8 + indent }}
      onClick={onClick}
    >
      {dot ? (
        <span className={styles.dot} style={{ background: dot }} />
      ) : null}
      <span className={styles.filterLabel}>{label}</span>
    </button>
  );
}
