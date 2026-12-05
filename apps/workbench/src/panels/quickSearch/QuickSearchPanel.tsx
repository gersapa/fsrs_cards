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
import { resolveReviewHistoryOpenShortcut } from "../../shell/reviewHistory";
import {
  adHocCardScope,
  adHocReviewRequest,
  startAdHocReview,
  type AdHocReviewMode,
} from "../../shell/adHocReview";
import {
  ContextMenu,
  type ContextMenuCloseReason,
} from "../../shell/ContextMenu";
import { reviewContextMenuItem } from "../../shell/reviewMenu";
import { useServices } from "../../shell/PanelServicesContext";
import { SearchFields } from "../../shell/SearchFields";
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
  const [busy, setBusy] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const menuTriggerRef = useRef<HTMLElement | null>(null);
  const historyOpenRef = useRef<() => void>(() => {});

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

  // Alt+H also works when focus has left the search box for a result row. The
  // listener is scoped to the panel's own document and focus.
  useEffect(() => {
    const node = panelRef.current;
    if (!node) {
      return;
    }
    const doc = node.ownerDocument;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      if (
        !node.contains(target) &&
        !node.contains(doc.activeElement)
      ) {
        return;
      }
      if (
        !resolveReviewHistoryOpenShortcut(
          {
            key: event.key,
            code: event.code,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
            repeat: event.repeat,
            isComposing: event.isComposing,
            altGraph: event.getModifierState?.("AltGraph") ?? false,
            target,
          },
          { allowEditable: true },
        )
      ) {
        return;
      }
      event.preventDefault();
      historyOpenRef.current();
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, []);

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

  /** The result Alt+H describes: the active row, else a single selection. */
  function activeHistoryResult(): QuickResult | null {
    if (activeIndex >= 0 && results[activeIndex]) {
      return results[activeIndex];
    }
    if (selectedIds.size === 1) {
      return results.find((result) => selectedIds.has(result.id)) ?? null;
    }
    return null;
  }

  async function openHistoryForActive(): Promise<void> {
    const result = activeHistoryResult();
    if (!result) {
      return;
    }
    if (result.kind === "card") {
      events.emit("reviewHistory.openRequested", {
        cardId: result.cardId,
        cardLabel: result.primary,
      });
      return;
    }
    try {
      const note = await client.getNote(result.noteId);
      const card = note.cards[0];
      if (card) {
        events.emit("reviewHistory.openRequested", {
          cardId: card.card_id,
          cardLabel: result.primary,
        });
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load the note's cards.",
      );
    }
  }

  historyOpenRef.current = () => {
    void openHistoryForActive();
  };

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
      void reviewSelection(event.shiftKey ? "forced" : "standard");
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
    menuTriggerRef.current = event.currentTarget;
    setMenu({
      x: Math.min(event.clientX, window.innerWidth - 140),
      y: Math.min(event.clientY, window.innerHeight - 56),
    });
  }

  async function reviewSelection(mode: AdHocReviewMode) {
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
      const request = adHocReviewRequest(
        mode,
        `${cardIds.length} Quick Search card${
          cardIds.length === 1 ? "" : "s"
        }`,
        adHocCardScope(cardIds),
      );
      startAdHocReview(request, (payload) => {
        events.emit("review.adHocRequested", payload);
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
        <SearchFields
          keyword={{
            value: keywordInput,
            onChange: (value) => setKeywordInput(value),
            onKeyDown: handleInputKeyDown,
            inputRef,
            label: "Quick search",
            placeholder: "Search cards — try deck:Default, tag:geo, is:due",
          }}
          meaning={{
            value: meaningInput,
            onChange: (value) => setMeaningInput(value),
            onKeyDown: handleInputKeyDown,
            label: "Quick search by meaning",
            placeholder:
              retrieval?.available === false
                ? "Semantic search unavailable"
                : "Search by meaning — e.g. cardiac valve",
            disabled: retrieval !== null && retrieval.available !== true,
            title:
              "Rank the grammar results by meaning; both fields combine with AND",
          }}
          matchCase={matchCase}
          onToggleMatchCase={() => {
            const next = !matchCase;
            setMatchCase(next);
            setMatchCaseState(next);
          }}
          onClear={() => {
            setKeywordInput("");
            setMeaningInput("");
          }}
          clearDisabled={keywordInput === "" && meaningInput === ""}
          clearTitle="Clear both search fields"
          helpSubject="Quick Search"
          helpHint="Grammar and meaning search; results open in Review, and previews follow the pointer."
          testId="quick-search-bar"
          meaningTestId="quick-search-meaning-bar"
          matchCaseTestId="quick-search-match-case"
          clearTestId="quick-search-clear"
        />

        {showSemanticHint ? (
          <div className={styles.semanticHint}>
            <span>
              Semantic index: {retrieval.indexed}/{retrieval.total} — updates
              in the background. Manage it in Browser.
            </span>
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

        {status === "ready" && hasSearch && matchTotal !== null ? (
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
            <button
              type="button"
              className={styles.moreLink}
              onClick={openInBrowser}
            >
              Open in Browser
            </button>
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

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Quick Search actions"
          testId="quick-search-menu"
          container={panelRef.current}
          onClose={(reason?: ContextMenuCloseReason) => {
            setMenu(null);
            if (reason === "escape") {
              menuTriggerRef.current?.focus({ preventScroll: true });
            }
          }}
          items={[
            reviewContextMenuItem({
              testId: "quick-search-review",
              disabled: busy || (selectedIds.size === 0 && activeIndex < 0),
              onSelect: (mode) => void reviewSelection(mode),
            }),
          ]}
        />
      ) : null}
    </section>
  );
}
