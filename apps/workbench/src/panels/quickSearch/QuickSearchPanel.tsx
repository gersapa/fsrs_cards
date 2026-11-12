import type { NoteTypeOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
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
import {
  claimHoverPreviewOwner,
  createHoverPreviewOwner,
  releaseHoverPreviewOwner,
  subscribeHoverPreviewOwner,
} from "../../shell/hoverPreviewOwner";
import { ownerWindowOf } from "../../shell/portalTarget";
import { useServices } from "../../shell/PanelServicesContext";
import { SparkleIcon } from "../../shell/searchIcons";
import {
  getQuickSearchPrefs,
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
  const panelRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const generationRef = useRef(0);
  const noteTypesPromise = useRef<Promise<NoteTypeOut[]> | null>(null);
  const noteTypesRef = useRef<Map<string, NoteTypeOut>>(new Map());
  const previewTimer = useRef<number | null>(null);
  /** Claimed while this panel's thumbnail is visible (one preview app-wide). */
  const [previewOwner] = useState(createHoverPreviewOwner);
  const [noteTypes, setNoteTypes] = useState<Map<string, NoteTypeOut>>(
    new Map(),
  );
  const [prefs, setPrefs] = useState<QuickSearchPrefs>(() =>
    getQuickSearchPrefs(),
  );
  const [searchPrefs, setSearchPrefs] = useState<SearchPrefs>(() =>
    getSearchPrefs(),
  );
  const [keywordInput, setKeywordInput] = useState("");
  const [keywordQuery, setKeywordQuery] = useState("");
  const [meaningInput, setMeaningInput] = useState("");
  const [meaningQuery, setMeaningQuery] = useState("");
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
  const [matchCase, setMatchCaseState] = useState(() => getMatchCase());
  const [retrieval, setRetrieval] = useState<RetrievalStatusLite | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const semanticActive =
    meaningQuery.trim() !== "" && retrieval?.available === true;
  const hasSearch =
    keywordQuery.trim() !== "" || meaningQuery.trim() !== "";
  const rowLimit = expanded ? 20 : prefs.rowsShown;
  const hasMore = matchTotal !== null && results.length < matchTotal;

  useEffect(() => {
    setExpanded(false);
  }, [prefs.rowsShown, keywordInput, meaningInput]);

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
  }, [clearPreview, keywordInput, meaningInput, semanticActive]);

  useEffect(() => {
    clearPreview();
  }, [clearPreview, results, prefs.hoverDelayMs]);

  /** One thumbnail app-wide, across split panes and detached windows. */
  useEffect(
    () =>
      subscribeHoverPreviewOwner((owner) => {
        if (owner !== null && owner !== previewOwner) {
          clearPreview();
        }
      }),
    [clearPreview, previewOwner],
  );

  useLayoutEffect(() => {
    if (!preview) {
      return;
    }
    claimHoverPreviewOwner(previewOwner);
    return () => releaseHoverPreviewOwner(previewOwner);
  }, [preview, previewOwner]);

  /**
   * Clicking anywhere, a window blur/hide, or leaving the pane dismisses the
   * thumbnail; clicking a result must never leave it behind.
   */
  useEffect(() => {
    if (!preview) {
      return;
    }
    const win = ownerWindowOf(panelRef.current);
    const doc = win.document;
    const dismiss = () => clearPreview();
    const onVisibility = () => {
      if (doc.hidden) {
        dismiss();
      }
    };
    doc.addEventListener("pointerdown", dismiss, true);
    doc.addEventListener("visibilitychange", onVisibility);
    win.addEventListener("blur", dismiss);
    return () => {
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("visibilitychange", onVisibility);
      win.removeEventListener("blur", dismiss);
    };
  }, [preview, clearPreview]);

  /** Escape dismisses a hover preview (and cancels a pending reveal). */
  useEffect(() => {
    const win = ownerWindowOf(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        clearPreview();
      }
    };
    win.document.addEventListener("keydown", onKeyDown);
    return () => {
      win.document.removeEventListener("keydown", onKeyDown);
    };
  }, [clearPreview]);

  const runSearch = useCallback(
    async (
      nextKeyword: string,
      nextMeaning: string,
      generation: number,
      signal: AbortSignal,
    ) => {
      setStatus("loading");
      setError(null);
      try {
        if (nextMeaning !== "") {
          await ensureNoteTypes();
          const found = await searchSemantic(
            client,
            nextMeaning,
            rowLimit,
            {
              filter: nextKeyword,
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
            query: nextKeyword,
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
        setKeywordQuery(nextKeyword);
        setMeaningQuery(nextMeaning);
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
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    const generation = ++generationRef.current;
    const trimmedKeyword = keywordInput.trim();
    const trimmedMeaning = meaningInput.trim();
    if (trimmedKeyword === "" && trimmedMeaning === "") {
      setKeywordQuery("");
      setMeaningQuery("");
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
      void runSearch(
        trimmedKeyword,
        trimmedMeaning,
        generation,
        controller.signal,
      );
    }, QUICK_SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    keywordInput,
    meaningInput,
    rowLimit,
    refreshToken,
    runSearch,
    retrieval?.available,
  ]);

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
    clearPreview();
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
      setKeywordInput("");
      setMeaningInput("");
      setMenu(null);
    }
  }

  function handleRowContextMenu(
    event: ReactMouseEvent<HTMLDivElement>,
    index: number,
  ) {
    event.preventDefault();
    clearPreview();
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
    clearPreview();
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
    if (keywordQuery.trim() === "" && meaningQuery.trim() === "") {
      return;
    }
    events.emit("browse.searchRequested", {
      query: keywordQuery,
      meaning: meaningQuery,
      focusSearch: true,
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
    status === "ready" && hasSearch && resultCount === 0;
  const showSemanticHint =
    semanticActive && retrieval !== null && retrieval.indexed < retrieval.total;

  return (
    <section
      ref={panelRef}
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
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          {keywordInput !== "" ? (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Clear quick search"
              title="Clear"
              onClick={() => setKeywordInput("")}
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
        </div>
        <div className={styles.meaningBar} data-testid="quick-search-meaning-bar">
          <span className={styles.meaningIcon} aria-hidden="true">
            <SparkleIcon />
          </span>
          <input
            className={styles.searchInput}
            type="search"
            aria-label="Quick search by meaning"
            placeholder={
              retrieval?.available === false
                ? "Semantic search unavailable"
                : "Search by meaning — e.g. cardiac valve"
            }
            value={meaningInput}
            disabled={retrieval !== null && retrieval.available !== true}
            title="Rank the grammar results by meaning; both fields combine with AND"
            onChange={(event) => setMeaningInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          {meaningInput !== "" ? (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Clear meaning search"
              title="Clear the meaning search"
              onClick={() => setMeaningInput("")}
            >
              ×
            </button>
          ) : null}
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

        {keywordInput.trim() === "" && meaningInput.trim() === "" ? (
          <p className={styles.hint}>
            Type a Browser search, or describe a concept in the meaning field.
            Both fields combine with AND.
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
        hasSearch &&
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
          container={panelRef.current}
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
