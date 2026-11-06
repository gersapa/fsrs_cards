import type { NoteTypeOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";

import {
  getMatchCase,
  setMatchCase,
  subscribeMatchCase,
} from "../../shell/matchCase";
import { useServices } from "../../shell/PanelServicesContext";
import { SparkleIcon } from "../../shell/searchIcons";
import {
  getQuickSearchPrefs,
  saveQuickSearchPrefs,
  subscribeQuickSearchPrefs,
  type QuickSearchPrefs,
} from "../../shell/quickSearchPreferences";
import { takePendingQuickSearchIntent } from "../../shell/quickSearchIntent";
import { QUICK_SEARCH_DELAY_MS } from "../../shell/searchTiming";
import {
  formatSemanticMatch,
  semanticMatchTitle,
} from "../../shell/semanticMatch";
import {
  getSearchPrefs,
  subscribeSearchPrefs,
  type SearchPrefs,
} from "../../shell/searchPreferences";
import type { PanelProps } from "../../shell/types";
import {
  browserRowToResult,
  dedupeCardIds,
  rangeIds,
  semanticHitToResult,
  type QuickResult,
} from "./quickSearchResults";
import {
  getRetrievalStatusLite,
  indexSemanticBatch,
  searchSemantic,
  type RetrievalStatusLite,
} from "./retrievalAdapter";
import { QuickSearchPreview } from "./QuickSearchPreview";
import styles from "./QuickSearchPanel.module.css";

interface PreviewState {
  result: QuickResult;
  anchor: DOMRect;
}

interface ContextMenuState {
  x: number;
  y: number;
}

export function QuickSearchPanel(_props: PanelProps) {
  const { client, events } = useServices();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const generationRef = useRef(0);
  const noteTypesPromise = useRef<Promise<NoteTypeOut[]> | null>(null);
  const noteTypesRef = useRef<Map<string, NoteTypeOut>>(new Map());
  const previewTimer = useRef<number | null>(null);
  const [noteTypes, setNoteTypes] = useState<Map<string, NoteTypeOut>>(
    new Map(),
  );
  const [prefs, setPrefs] = useState<QuickSearchPrefs>(() =>
    getQuickSearchPrefs(),
  );
  const [searchPrefs, setSearchPrefs] = useState<SearchPrefs>(() =>
    getSearchPrefs(),
  );
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<QuickResult[]>([]);
  const [matchTotal, setMatchTotal] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeIndex, setActiveIndex] = useState(-1);
  const [anchorIndex, setAnchorIndex] = useState(-1);
  const [semantic, setSemantic] = useState(prefs.semantic);
  const [matchCase, setMatchCaseState] = useState(() => getMatchCase());
  const [retrieval, setRetrieval] = useState<RetrievalStatusLite | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const semanticActive = semantic && retrieval?.available === true;
  const rowLimit = expanded ? 20 : prefs.rowsShown;
  const hasMore = matchTotal !== null && results.length < matchTotal;

  useEffect(() => {
    setExpanded(false);
  }, [prefs.rowsShown, queryInput]);

  const refreshRetrieval = useCallback(async () => {
    setRetrieval(await getRetrievalStatusLite(client));
  }, [client]);

  const ensureNoteTypes = useCallback(async (): Promise<
    Map<string, NoteTypeOut>
  > => {
    if (!noteTypesPromise.current) {
      noteTypesPromise.current = client
        .listNoteTypes()
        .then((list) => {
          const map = new Map(list.map((type) => [type.key, type]));
          noteTypesRef.current = map;
          setNoteTypes(map);
          return list;
        })
        .catch(() => {
          noteTypesPromise.current = null;
          return [] as NoteTypeOut[];
        });
    }
    await noteTypesPromise.current;
    return noteTypesRef.current;
  }, [client]);

  useEffect(() => {
    void refreshRetrieval();
    void ensureNoteTypes();
  }, [ensureNoteTypes, refreshRetrieval]);

  useEffect(() => {
    return subscribeQuickSearchPrefs(() => setPrefs(getQuickSearchPrefs()));
  }, []);

  useEffect(
    () => subscribeSearchPrefs(() => setSearchPrefs(getSearchPrefs())),
    [],
  );

  useEffect(() => subscribeMatchCase(setMatchCaseState), []);

  useEffect(() => {
    const pending = takePendingQuickSearchIntent();
    if (pending && pending.focusSearch !== false) {
      inputRef.current?.focus();
    }
    return events.on("quickSearch.searchIntent", (intent) => {
      if (intent.focusSearch !== false) {
        inputRef.current?.focus();
      }
    });
  }, [events]);

  useEffect(() => {
    const bump = () => setRefreshToken((value) => value + 1);
    const offs = [
      events.on("cards.changed", bump),
      events.on("note.saved", bump),
      events.on("note.deleted", bump),
      events.on("library.changed", bump),
      events.on("decks.changed", bump),
    ];
    return () => offs.forEach((off) => off());
  }, [events]);

  const clearPreview = useCallback(() => {
    if (previewTimer.current !== null) {
      window.clearTimeout(previewTimer.current);
      previewTimer.current = null;
    }
    setPreview(null);
  }, []);

  const schedulePreview = useCallback(
    (result: QuickResult, element: HTMLElement) => {
      clearPreview();
      if (prefs.hoverDelayMs <= 0) {
        return;
      }
      const anchor = element.getBoundingClientRect();
      previewTimer.current = window.setTimeout(() => {
        previewTimer.current = null;
        setPreview({ result, anchor });
      }, prefs.hoverDelayMs);
    },
    [clearPreview, prefs.hoverDelayMs],
  );

  useEffect(() => () => clearPreview(), [clearPreview]);

  useEffect(() => {
    clearPreview();
  }, [clearPreview, queryInput, semanticActive]);

  useEffect(() => {
    clearPreview();
  }, [clearPreview, results, prefs.hoverDelayMs]);

  const runSearch = useCallback(
    async (nextQuery: string, generation: number, signal: AbortSignal) => {
      setStatus("loading");
      setError(null);
      try {
        if (semanticActive) {
          await ensureNoteTypes();
          const found = await searchSemantic(
            client,
            nextQuery,
            rowLimit,
            {
              minScore: searchPrefs.minSimilarity / 100,
              signal,
            },
          );
          if (generation !== generationRef.current) {
            return;
          }
          if (found === null) {
            await refreshRetrieval();
            setResults([]);
            setMatchTotal(null);
            setStatus("error");
            setError("Semantic search is unavailable right now.");
            return;
          }
          const mapped = found.items.map((hit, index) =>
            semanticHitToResult(hit, noteTypesRef.current, index + 1),
          );
          setMatchTotal(found.matched);
          setResults(mapped.slice(0, rowLimit));
        } else {
          const page = await client.searchBrowserCards({
            query: nextQuery,
            sort: "sort_field",
            direction: "asc",
            limit: rowLimit,
            offset: 0,
            caseSensitive: matchCase,
            signal,
          });
          if (generation !== generationRef.current) {
            return;
          }
          const mapped = page.items.map(browserRowToResult);
          setMatchTotal(page.total);
          setResults(mapped.slice(0, rowLimit));
        }
        if (signal.aborted) {
          return;
        }
        setQuery(nextQuery);
        setStatus("ready");
        setSelectedIds(new Set());
        setActiveIndex(-1);
        setAnchorIndex(-1);
        setPreview(null);
      } catch (caught) {
        if (signal.aborted || generation !== generationRef.current) {
          return;
        }
        setResults([]);
        setMatchTotal(null);
        setSelectedIds(new Set());
        setActiveIndex(-1);
        setAnchorIndex(-1);
        setStatus("error");
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not run the quick search.",
        );
      }
    },
    [
      client,
      ensureNoteTypes,
      matchCase,
      refreshRetrieval,
      rowLimit,
      searchPrefs.minSimilarity,
      semanticActive,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    const generation = ++generationRef.current;
    const trimmed = queryInput.trim();
    if (trimmed === "") {
      setQuery("");
      setResults([]);
      setMatchTotal(null);
      setStatus("idle");
      setError(null);
      setSelectedIds(new Set());
      setActiveIndex(-1);
      setAnchorIndex(-1);
      setPreview(null);
      return () => controller.abort();
    }
    const timer = window.setTimeout(() => {
      void runSearch(trimmed, generation, controller.signal);
    }, QUICK_SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [queryInput, rowLimit, refreshToken, runSearch, semanticActive]);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const closeOnPointer = (event: PointerEvent) => {
      if (
        !(event.target as Element).closest("[data-quick-search-menu]")
      ) {
        setMenu(null);
      }
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
      }
    };
    const close = () => setMenu(null);
    document.addEventListener("pointerdown", closeOnPointer);
    document.addEventListener("keydown", closeOnKey);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointer);
      document.removeEventListener("keydown", closeOnKey);
      document.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  function selectIndex(index: number, extend: boolean, toggle = false) {
    const result = results[index];
    if (!result) {
      return;
    }
    if (extend && anchorIndex >= 0) {
      setSelectedIds(rangeIds(results, anchorIndex, index));
      setActiveIndex(index);
      return;
    }
    if (toggle) {
      setSelectedIds((current) => {
        const next = new Set(current);
        if (next.has(result.id)) {
          next.delete(result.id);
        } else {
          next.add(result.id);
        }
        return next;
      });
      setActiveIndex(index);
      setAnchorIndex(index);
      return;
    }
    setSelectedIds(new Set([result.id]));
    setActiveIndex(index);
    setAnchorIndex(index);
  }

  function handleRowClick(
    event: ReactMouseEvent<HTMLDivElement>,
    index: number,
  ) {
    selectIndex(index, event.shiftKey, event.ctrlKey || event.metaKey);
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (results.length === 0) {
        return;
      }
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        activeIndex < 0
          ? direction > 0
            ? 0
            : results.length - 1
          : Math.min(
              results.length - 1,
              Math.max(0, activeIndex + direction),
            );
      selectIndex(nextIndex, event.shiftKey);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      void reviewSelection();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setQueryInput("");
      setMenu(null);
    }
  }

  function handleRowContextMenu(
    event: ReactMouseEvent<HTMLDivElement>,
    index: number,
  ) {
    event.preventDefault();
    const result = results[index];
    if (!result) {
      return;
    }
    if (!selectedIds.has(result.id)) {
      setSelectedIds(new Set([result.id]));
      setActiveIndex(index);
      setAnchorIndex(index);
    }
    setMenu({
      x: Math.min(event.clientX, window.innerWidth - 140),
      y: Math.min(event.clientY, window.innerHeight - 56),
    });
  }

  async function reviewSelection() {
    if (busy) {
      return;
    }
    const targets = results.filter((result) => selectedIds.has(result.id));
    const fallback =
      targets.length === 0 && activeIndex >= 0 ? results[activeIndex] : null;
    const chosen = targets.length > 0 ? targets : fallback ? [fallback] : [];
    if (chosen.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let cardIds: string[];
      if (semanticActive) {
        const notes = await Promise.all(
          chosen.map((result) => client.getNote(result.noteId)),
        );
        cardIds = dedupeCardIds(
          notes.flatMap((note) => note.cards.map((card) => card.card_id)),
        );
      } else {
        cardIds = dedupeCardIds(
          chosen.flatMap((result) =>
            result.kind === "card" ? [result.cardId] : [],
          ),
        );
      }
      if (cardIds.length === 0) {
        setError("No cards found for the selected results.");
        return;
      }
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
      events.emit("session.started", {
        sessionId: state.session.session_id,
      });
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not start the review.";
      setError(
        message.includes("empty_session")
          ? "No cards match this selection."
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  function openInBrowser() {
    if (query.trim() === "") {
      return;
    }
    events.emit("browse.searchRequested", {
      query,
      focusSearch: true,
      semantic: semanticActive,
    });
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
        const batch = await indexSemanticBatch(
          client,
          searchPrefs.indexBatchSize,
        );
        if (!batch) {
          break;
        }
        setRetrieval((current) =>
          current
            ? {
                ...current,
                indexed: batch.indexed,
                total: batch.total,
                coverage: batch.total > 0 ? batch.indexed / batch.total : 1,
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
    } finally {
      setIndexing(false);
    }
  }

  const resultCount = results.length;
  const selectedCount = selectedIds.size;
  const showEmptyHint =
    status === "ready" && query !== "" && resultCount === 0;
  const showSemanticHint =
    semanticActive && retrieval !== null && retrieval.indexed < retrieval.total;

  return (
    <section
      className={styles.panel}
      data-testid="quick-search-panel"
      onScroll={clearPreview}
    >
      <div className={styles.column}>
        <div className={styles.searchBar} data-testid="quick-search-bar">
          <input
            ref={inputRef}
            className={styles.searchInput}
            type="search"
            aria-label="Quick search"
            placeholder="Search cards…"
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          {queryInput !== "" ? (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Clear quick search"
              title="Clear"
              onClick={() => setQueryInput("")}
            >
              ×
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Match case"
            aria-pressed={matchCase}
            title={
              matchCase
                ? "Match case on: text is matched exactly"
                : "Match case off: text is matched ignoring case"
            }
            data-testid="quick-search-match-case"
            onClick={() => {
              const next = !matchCase;
              setMatchCase(next);
              setMatchCaseState(next);
            }}
          >
            Aa
          </button>
          <button
            type="button"
            className={`${styles.iconButton} ${
              semanticActive ? styles.semanticOn : ""
            }`}
            aria-label="Semantic search"
            aria-pressed={semanticActive}
            title={
              retrieval?.available
                ? "Semantic search"
                : "Semantic search is unavailable"
            }
            data-testid="quick-search-semantic"
            disabled={retrieval?.available !== true}
            onClick={() => {
              if (retrieval?.available !== true) {
                return;
              }
              const next = !semantic;
              setSemantic(next);
              saveQuickSearchPrefs({ ...getQuickSearchPrefs(), semantic: next });
            }}
          >
            <SparkleIcon />
          </button>
        </div>

        {showSemanticHint ? (
          <div className={styles.semanticHint}>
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

        {queryInput.trim() === "" ? (
          <p className={styles.hint}>
            Type to search cards. The full Browser syntax works here.
          </p>
        ) : status === "loading" && results.length === 0 ? (
          <p className={styles.hint} aria-busy="true">
            Searching…
          </p>
        ) : showEmptyHint ? (
          <p className={styles.hint}>No cards match this search.</p>
        ) : (
          <ul
            className={styles.results}
            role="listbox"
            aria-label="Quick search results"
            aria-busy={status === "loading"}
            aria-multiselectable="true"
            data-testid="quick-search-results"
          >
            {results.map((result, index) => {
              const selected = selectedIds.has(result.id);
              return (
                <li key={result.id}>
                  <div
                    className={`${styles.result} ${
                      selected ? styles.resultSelected : ""
                    } ${index === activeIndex ? styles.resultActive : ""}`}
                    role="option"
                    aria-selected={selected}
                    data-testid="quick-search-result"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => handleRowClick(event, index)}
                    onContextMenu={(event) =>
                      handleRowContextMenu(event, index)
                    }
                    onMouseEnter={(event) =>
                      schedulePreview(result, event.currentTarget)
                    }
                    onMouseLeave={clearPreview}
                  >
                    {result.kind === "note" ? (
                      <span
                        className={styles.resultMatch}
                        title={semanticMatchTitle(result.match.score)}
                      >
                        {formatSemanticMatch(
                          result.match.rank,
                          result.match.score,
                        )}
                      </span>
                    ) : null}
                    <span className={styles.resultBody}>
                      <span className={styles.primary}>
                        {result.primary || "—"}
                      </span>
                      <span className={styles.secondary}>
                        {result.secondary}
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {status === "ready" &&
        query !== "" &&
        matchTotal !== null &&
        matchTotal > 0 ? (
          <p className={styles.moreHint} data-testid="quick-search-more">
            <span>
              {hasMore
                ? `Showing ${results.length} of ${matchTotal} match${
                    matchTotal === 1 ? "" : "es"
                  }.`
                : `${matchTotal} match${matchTotal === 1 ? "" : "es"}.`}
            </span>
            {hasMore && !expanded && prefs.rowsShown < 20 ? (
              <button
                type="button"
                className={styles.moreLink}
                onClick={() => setExpanded(true)}
              >
                Show more
              </button>
            ) : null}
            {hasMore ? (
              <button
                type="button"
                className={styles.moreLink}
                onClick={openInBrowser}
              >
                Open in Browser
              </button>
            ) : null}
          </p>
        ) : null}

        <p className={styles.footerHint}>
          {selectedCount > 0
            ? `${selectedCount} selected · Enter reviews`
            : "Enter reviews the focused card · Shift+click selects a block"}
        </p>
      </div>

      {preview ? (
        <QuickSearchPreview
          result={preview.result}
          anchor={preview.anchor}
          width={prefs.thumbnailWidth}
          noteTypes={noteTypes}
        />
      ) : null}

      {menu
        ? createPortal(
            <div
              className={styles.contextMenu}
              role="menu"
              data-quick-search-menu
              style={{ left: menu.x, top: menu.y }}
            >
              <button
                type="button"
                role="menuitem"
                className={styles.contextMenuItem}
                onClick={() => {
                  setMenu(null);
                  void reviewSelection();
                }}
              >
                Review
              </button>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
