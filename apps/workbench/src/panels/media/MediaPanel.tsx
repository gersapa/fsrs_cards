import type {
  MediaDetailOut,
  MediaKindFilter,
  MediaListItemOut,
  MediaListOut,
  MediaSort,
  MediaUsageFilter,
  SortDirection,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { mediaUrl } from "../../media/mediaSource";
import { ContextMenu, type ContextMenuItem } from "../../shell/ContextMenu";
import {
  claimHoverPreviewOwner,
  createHoverPreviewOwner,
  releaseHoverPreviewOwner,
  subscribeHoverPreviewOwner,
} from "../../shell/hoverPreviewOwner";
import { useServices } from "../../shell/PanelServicesContext";
import { ownerWindowOf } from "../../shell/portalTarget";
import {
  navigationMode,
  navigationTarget,
  pageStep,
  rangeIds,
  toggleId,
} from "../../shell/rowSelection";
import { MediaDetailsPane } from "./MediaDetailsPane";
import { MediaHoverPreview } from "./MediaHoverPreview";
import { MediaLibraryGrid } from "./MediaLibraryGrid";
import { MediaLibraryList } from "./MediaLibraryList";
import { MediaLibraryToolbar } from "./MediaLibraryToolbar";
import {
  clampOffset,
  formatMediaBytes,
  gridTarget,
  nextSortDirection,
  pageBounds,
  selectionSummary,
} from "./mediaManagerModel";
import {
  getMediaLibraryPrefs,
  saveMediaLibraryPrefs,
  type MediaView,
} from "./mediaPreferences";
import styles from "./MediaPanel.module.css";

interface HoverState {
  item: MediaListItemOut;
  x: number;
  y: number;
}

interface MenuState {
  item: MediaListItemOut;
  x: number;
  y: number;
}

export function MediaPanel() {
  const { client, events } = useServices();
  const panelRef = useRef<HTMLElement | null>(null);
  const initialPrefs = useRef(getMediaLibraryPrefs()).current;
  const [view, setView] = useState<MediaView>(initialPrefs.view);
  const [sort, setSort] = useState<MediaSort>(initialPrefs.sort);
  const [direction, setDirection] = useState<SortDirection>(
    initialPrefs.direction,
  );
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(
    initialPrefs.pageSize,
  );
  const [detailsOpen, setDetailsOpen] = useState(initialPrefs.detailsOpen);
  const [kind, setKind] = useState<MediaKindFilter>("all");
  const [usage, setUsage] = useState<MediaUsageFilter>("all");
  const [search, setSearch] = useState("");
  const [committedQ, setCommittedQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<MediaListOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MediaDetailOut | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  const listGeneration = useRef(0);
  const listAbort = useRef<AbortController | null>(null);
  const detailGeneration = useRef(0);
  const detailAbort = useRef<AbortController | null>(null);
  const refreshTimer = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const hoverPoint = useRef({ x: 0, y: 0 });
  const previewOwner = useRef(createHoverPreviewOwner()).current;

  const pageItems = useMemo(() => page?.items ?? [], [page]);
  const pageIds = useMemo(
    () => pageItems.map((item) => item.media_id),
    [pageItems],
  );
  const summary = useMemo(
    () => selectionSummary(pageItems, selected),
    [pageItems, selected],
  );

  const load = useCallback(async () => {
    const generation = ++listGeneration.current;
    listAbort.current?.abort();
    const controller = new AbortController();
    listAbort.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await client.listMedia(
        {
          kind,
          usage,
          q: committedQ,
          sort,
          direction,
          limit: pageSize,
          offset,
        },
        { signal: controller.signal },
      );
      if (generation !== listGeneration.current) {
        return;
      }
      const clamped = clampOffset(offset, result.total, pageSize);
      if (clamped !== offset) {
        setOffset(clamped);
        return;
      }
      setPage(result);
      setSelected((current) =>
        current.filter((id) =>
          result.items.some((item) => item.media_id === id),
        ),
      );
      setFocusedId((current) => {
        if (current && result.items.some((item) => item.media_id === current)) {
          return current;
        }
        return result.items[0]?.media_id ?? null;
      });
    } catch (caught) {
      if (
        generation !== listGeneration.current ||
        (caught instanceof DOMException && caught.name === "AbortError")
      ) {
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "Could not load media.",
      );
    } finally {
      if (generation === listGeneration.current) {
        setLoading(false);
      }
    }
  }, [client, committedQ, direction, kind, offset, pageSize, sort, usage]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    saveMediaLibraryPrefs({ view, sort, direction, pageSize, detailsOpen });
  }, [detailsOpen, direction, pageSize, sort, view]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = search.trim();
      if (next !== committedQ) {
        setCommittedQ(next);
        setOffset(0);
        setSelected([]);
        setAnchorId(null);
        setFocusedId(null);
      }
    }, 250);
    return () => window.clearTimeout(handle);
  }, [committedQ, search]);

  useEffect(() => {
    const schedule = () => {
      if (refreshTimer.current !== null) {
        window.clearTimeout(refreshTimer.current);
      }
      refreshTimer.current = window.setTimeout(() => {
        refreshTimer.current = null;
        void load();
      }, 150);
    };
    const unsubscribers = [
      events.on("media.changed", schedule),
      events.on("cards.changed", schedule),
      events.on("note.saved", schedule),
      events.on("note.deleted", schedule),
      events.on("library.changed", schedule),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
      if (refreshTimer.current !== null) {
        window.clearTimeout(refreshTimer.current);
      }
    };
  }, [events, load]);

  const activeDetailId =
    selected.length === 1
      ? selected[0]!
      : selected.length === 0
        ? focusedId
        : null;

  useEffect(() => {
    detailAbort.current?.abort();
    if (!detailsOpen || activeDetailId === null || selected.length > 1) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    const generation = ++detailGeneration.current;
    const controller = new AbortController();
    detailAbort.current = controller;
    const timer = window.setTimeout(() => {
      setDetailLoading(true);
      setDetailError(null);
      client
        .getMedia(activeDetailId, { signal: controller.signal })
        .then((result) => {
          if (generation === detailGeneration.current) {
            setDetail(result);
          }
        })
        .catch((caught: unknown) => {
          if (
            generation === detailGeneration.current &&
            !(caught instanceof DOMException && caught.name === "AbortError")
          ) {
            setDetailError(
              caught instanceof Error
                ? caught.message
                : "Could not load media details.",
            );
          }
        })
        .finally(() => {
          if (generation === detailGeneration.current) {
            setDetailLoading(false);
          }
        });
    }, 120);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeDetailId, client, detailsOpen, selected.length]);

  useEffect(
    () =>
      subscribeHoverPreviewOwner((owner) => {
        if (owner !== previewOwner) {
          clearHover();
        }
      }),
    [previewOwner],
  );

  useEffect(() => {
    const win = ownerWindowOf(panelRef.current);
    const clear = () => {
      clearHover();
    };
    const onVisibility = () => {
      if (win.document.visibilityState !== "visible") {
        clear();
      }
    };
    win.addEventListener("pointerdown", clear, true);
    win.addEventListener("wheel", clear, { passive: true });
    win.addEventListener("scroll", clear, true);
    win.addEventListener("resize", clear);
    win.addEventListener("blur", clear);
    win.document.addEventListener("visibilitychange", onVisibility);
    return () => {
      win.removeEventListener("pointerdown", clear, true);
      win.removeEventListener("wheel", clear);
      win.removeEventListener("scroll", clear, true);
      win.removeEventListener("resize", clear);
      win.removeEventListener("blur", clear);
      win.document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(
    () => () => {
      if (hoverTimer.current !== null) {
        window.clearTimeout(hoverTimer.current);
      }
      releaseHoverPreviewOwner(previewOwner);
    },
    [previewOwner],
  );

  function clearHover() {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    releaseHoverPreviewOwner(previewOwner);
    setHover(null);
  }

  function resetNavigation() {
    setSelected([]);
    setAnchorId(null);
    setFocusedId(null);
    setOffset(0);
  }

  function changeKind(next: MediaKindFilter) {
    setKind(next);
    resetNavigation();
  }

  function changeUsage(next: MediaUsageFilter) {
    setUsage(next);
    resetNavigation();
  }

  function changeSort(clicked: MediaSort) {
    const next = nextSortDirection(sort, direction, clicked);
    setSort(next.sort);
    setDirection(next.direction);
    resetNavigation();
  }

  function toggleDirection() {
    setDirection((current) => (current === "asc" ? "desc" : "asc"));
    resetNavigation();
  }

  function changePageSize(next: 25 | 50 | 100) {
    setPageSize(next);
    resetNavigation();
  }

  function changeView(next: MediaView) {
    setView(next);
  }

  function changePage(nextOffset: number) {
    setOffset(Math.max(0, nextOffset));
    setSelected([]);
    setAnchorId(null);
    setFocusedId(null);
  }

  function commitSearch() {
    const next = search.trim();
    if (next !== committedQ) {
      setCommittedQ(next);
      resetNavigation();
    }
  }

  function selectId(id: string, mode: "select" | "extend" | "focus") {
    if (mode === "extend") {
      setSelected(rangeIds(pageIds, anchorId ?? id, id) ?? [id]);
      setAnchorId((current) => current ?? id);
    } else {
      setSelected([id]);
      setAnchorId(id);
    }
    setFocusedId(id);
  }

  function handleRowClick(id: string, event: MouseEvent) {
    selectId(
      id,
      navigationMode(event.shiftKey, event.metaKey || event.ctrlKey),
    );
  }

  function handleToggle(id: string) {
    setSelected((current) => toggleId(current, id));
    setAnchorId(id);
    setFocusedId(id);
  }

  function handleToggleAll() {
    const allSelected =
      pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
    setSelected(allSelected ? [] : pageIds);
    setAnchorId(null);
    setFocusedId(pageIds[0] ?? null);
  }

  function focusElement(id: string) {
    const element = panelRef.current?.querySelector<HTMLElement>(
      `[data-testid="media-row-${id}"], [data-testid="media-tile-${id}"]`,
    );
    element?.focus();
    element?.scrollIntoView({ block: "nearest" });
  }

  function applyNavigation(index: number, mode: "select" | "extend" | "focus") {
    const id = pageIds[index];
    if (id === undefined) {
      return;
    }
    if (mode === "select") {
      setSelected([id]);
      setAnchorId(id);
    } else if (mode === "extend") {
      setSelected(rangeIds(pageIds, anchorId ?? id, id) ?? [id]);
    }
    setFocusedId(id);
    focusElement(id);
  }

  function handleKeyDown(event: KeyboardEvent, gridColumns?: number) {
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelected(pageIds);
      setAnchorId(pageIds[0] ?? null);
      setFocusedId(pageIds[0] ?? null);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (menu !== null) {
        setMenu(null);
      } else if (hover !== null) {
        clearHover();
      } else if (detailsOpen) {
        setDetailsOpen(false);
      } else {
        setSelected([]);
        setAnchorId(null);
      }
      return;
    }
    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      if (focusedId !== null) {
        handleToggle(focusedId);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (focusedId !== null) {
        setDetailsOpen(true);
      }
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      void deleteSelectionOrFocused();
      return;
    }
    if (event.key === "F10" && event.shiftKey) {
      event.preventDefault();
      const item = pageItems.find((entry) => entry.media_id === focusedId);
      const element = focusedId
        ? panelRef.current?.querySelector<HTMLElement>(
            `[data-testid="media-row-${focusedId}"], [data-testid="media-tile-${focusedId}"]`,
          )
        : null;
      if (item && element) {
        const rect = element.getBoundingClientRect();
        setMenu({ item, x: rect.left + 16, y: rect.top + 16 });
      }
      return;
    }

    const index = focusedId === null ? -1 : pageIds.indexOf(focusedId);
    if (gridColumns !== undefined) {
      const target = gridTarget({
        key: event.key,
        index,
        count: pageIds.length,
        columns: gridColumns,
        pageRows: 3,
        shiftKey: event.shiftKey,
        controlKey: command,
      });
      if (target === null) {
        return;
      }
      event.preventDefault();
      applyNavigation(target.index, target.mode);
      return;
    }
    const target = navigationTarget({
      key: event.key,
      shiftKey: event.shiftKey,
      controlKey: command,
      index,
      count: pageIds.length,
      pageStep: pageStep(panelRef.current?.clientHeight ?? 0, 44),
    });
    if (target === null) {
      return;
    }
    event.preventDefault();
    applyNavigation(target.index, target.mode);
  }

  function openMenu(item: MediaListItemOut, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ item, x: event.clientX, y: event.clientY });
    setFocusedId(item.media_id);
    setAnchorId(item.media_id);
    if (!selected.includes(item.media_id)) {
      setSelected([item.media_id]);
    }
  }

  function showHover(item: MediaListItemOut, event: MouseEvent) {
    if (
      detailsOpen &&
      selected.length === 1 &&
      selected[0] === item.media_id
    ) {
      return;
    }
    hoverPoint.current = { x: event.clientX, y: event.clientY };
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
    }
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      claimHoverPreviewOwner(previewOwner);
      setHover({
        item,
        x: hoverPoint.current.x,
        y: hoverPoint.current.y,
      });
    }, 400);
  }

  function confirm(message: string): boolean {
    return ownerWindowOf(panelRef.current).confirm(message);
  }

  function hint(text: string) {
    events.emit("status.hint", { text });
  }

  async function copyText(value: string, label: string) {
    try {
      await ownerWindowOf(panelRef.current).navigator.clipboard.writeText(value);
      hint(`${label} copied.`);
    } catch {
      hint(`Could not copy the ${label.toLowerCase()}.`);
    }
  }

  async function deleteOne(item: MediaListItemOut) {
    if (item.usage_count > 0 || busy) {
      return;
    }
    if (!confirm(`Delete "${item.original_name}"? This cannot be undone.`)) {
      return;
    }
    setBusy(true);
    try {
      await client.deleteMedia(item.media_id);
      events.emit("media.changed", {
        mediaIds: [item.media_id],
        deleted: true,
      });
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not delete media.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelection() {
    if (summary.deletable.length === 0) {
      hint("No unused media is selected.");
      return;
    }
    const count = summary.deletable.length;
    const blocked = summary.blocked.length;
    const suffix =
      blocked > 0 ? ` ${blocked} in-use item(s) will be kept.` : "";
    if (
      !confirm(
        `Delete ${count} unused item(s)?${suffix} This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.bulkDeleteMedia(
        summary.deletable.map((item) => item.media_id),
      );
      if (result.deleted.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.deleted,
          deleted: true,
        });
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
      if (result.missing.length > 0) {
        hint(`${result.missing.length} item(s) were already gone.`);
      }
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not delete media.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelectionOrFocused() {
    if (selected.length > 0) {
      await deleteSelection();
      return;
    }
    const item = pageItems.find((entry) => entry.media_id === focusedId);
    if (item) {
      await deleteOne(item);
    }
  }

  async function deleteUnused() {
    const count = page?.unused_count ?? 0;
    if (count === 0 || busy) {
      return;
    }
    if (
      !confirm(
        `Delete ${count} unused item(s) matching this type and search? This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.deleteUnusedMedia({
        kind,
        q: committedQ,
      });
      if (result.deleted.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.deleted,
          deleted: true,
        });
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not delete media.");
    } finally {
      setBusy(false);
    }
  }

  const bounds = pageBounds(page?.total ?? 0, offset, pageSize);
  const total = page?.total ?? 0;
  const canPrevious = offset > 0;
  const canNext = offset + pageSize < total;
  const emptyMessage =
    kind === "audio"
      ? "Audio isn’t supported yet; there is nothing to show here."
      : kind === "video"
        ? "Video isn’t supported yet; there is nothing to show here."
        : committedQ !== "" || usage !== "all" || kind !== "all"
          ? "No media matches these filters."
          : "No media yet. Insert an image from the note editor.";

  const menuItems: ContextMenuItem[] = menu
    ? [
        {
          label: "Show details",
          onSelect: () => setDetailsOpen(true),
        },
        {
          label: "Open used-by note",
          disabled:
            detail === null ||
            detail.media_id !== menu.item.media_id ||
            detail.used_by.length !== 1,
          onSelect: () => {
            const reference = detail?.used_by[0];
            if (reference) {
              events.emit("note.editRequested", { noteId: reference.note_id });
            }
          },
        },
        {
          label: "Copy media reference",
          onSelect: () =>
            void copyText(mediaUrl(menu.item.media_id), "Reference"),
        },
        {
          label: "Copy original name",
          onSelect: () =>
            void copyText(menu.item.original_name, "Original name"),
        },
        {
          label: "Delete",
          danger: true,
          disabled: menu.item.usage_count > 0,
          onSelect: () => void deleteOne(menu.item),
        },
      ]
    : [];

  return (
    <section
      ref={panelRef}
      className={styles.root}
      data-testid="media-panel"
      data-view={view}
      aria-busy={loading}
    >
      <MediaLibraryToolbar
        kind={kind}
        usage={usage}
        search={search}
        view={view}
        sort={sort}
        direction={direction}
        pageSize={pageSize}
        counts={page?.kind_counts ?? null}
        loading={loading}
        busy={busy}
        unusedCount={page?.unused_count ?? 0}
        onKind={changeKind}
        onUsage={changeUsage}
        onSearch={(value) => {
          setSearch(value);
          if (value.trim() === "" && committedQ !== "") {
            setCommittedQ("");
            resetNavigation();
          }
        }}
        onCommitSearch={commitSearch}
        onView={changeView}
        onSort={changeSort}
        onDirection={toggleDirection}
        onPageSize={changePageSize}
        onRefresh={() => void load()}
        onDeleteUnused={() => void deleteUnused()}
      />

      {error !== null ? (
        <div className={styles.errorBar} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.button}
            onClick={() => void load()}
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className={styles.body}>
        <div className={styles.content}>
          {error !== null && page === null ? null : loading && page === null ? (
            <p className={styles.notice}>Loading media…</p>
          ) : pageItems.length === 0 ? (
            <div className={styles.empty} data-testid="media-empty">
              <p>{emptyMessage}</p>
              {committedQ !== "" || usage !== "all" || kind !== "all" ? (
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => {
                    setKind("all");
                    setUsage("all");
                    setSearch("");
                    setCommittedQ("");
                    resetNavigation();
                  }}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : view === "list" ? (
            <MediaLibraryList
              items={pageItems}
              selected={selected}
              focusedId={focusedId}
              sort={sort}
              direction={direction}
              busy={busy}
              onSort={changeSort}
              onToggle={handleToggle}
              onToggleAll={handleToggleAll}
              onRowClick={handleRowClick}
              onRowDoubleClick={() => setDetailsOpen(true)}
              onContextMenu={openMenu}
              onHover={showHover}
              onLeave={clearHover}
              onDelete={(item) => void deleteOne(item)}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <MediaLibraryGrid
              items={pageItems}
              selected={selected}
              focusedId={focusedId}
              busy={busy}
              onToggle={handleToggle}
              onItemClick={handleRowClick}
              onItemDoubleClick={() => setDetailsOpen(true)}
              onContextMenu={openMenu}
              onHover={showHover}
              onLeave={clearHover}
              onDelete={(item) => void deleteOne(item)}
              onKeyDown={handleKeyDown}
            />
          )}

          <footer className={styles.footer}>
            <span>
              {total === 0
                ? "0 items"
                : `Showing ${bounds.start}–${bounds.end} of ${total}`}
              {` · ${formatMediaBytes(page?.total_bytes ?? 0)}`}
            </span>
            <span>
              {selected.length > 0
                ? `${selected.length} selected · ${formatMediaBytes(summary.bytes)}`
                : `${page?.unused_count ?? 0} unused`}
            </span>
            <span className={styles.pager}>
              <button
                type="button"
                className={styles.button}
                onClick={() => changePage(offset - pageSize)}
                disabled={!canPrevious || loading}
              >
                Previous
              </button>
              <button
                type="button"
                className={styles.button}
                onClick={() => changePage(offset + pageSize)}
                disabled={!canNext || loading}
              >
                Next
              </button>
            </span>
          </footer>
        </div>

        {detailsOpen ? (
          <MediaDetailsPane
            detail={selected.length > 1 ? null : detail}
            selection={selected.length > 1 ? summary : null}
            loading={detailLoading}
            error={detailError}
            onRetry={() => {
              if (activeDetailId !== null) {
                setDetailError(null);
                setDetailLoading(true);
                client
                  .getMedia(activeDetailId)
                  .then(setDetail)
                  .catch((caught: unknown) =>
                    setDetailError(
                      caught instanceof Error
                        ? caught.message
                        : "Could not load media details.",
                    ),
                  )
                  .finally(() => setDetailLoading(false));
              }
            }}
            onClose={() => setDetailsOpen(false)}
            onOpenNote={(noteId) =>
              events.emit("note.editRequested", { noteId })
            }
            onCopyReference={(mediaId) =>
              void copyText(mediaUrl(mediaId), "Reference")
            }
            onDelete={() => {
              if (selected.length > 1) {
                void deleteSelection();
              } else if (detail !== null) {
                void deleteOne(detail);
              }
            }}
          />
        ) : null}
      </div>

      {hover !== null && menu === null ? (
        <MediaHoverPreview
          item={hover.item}
          x={hover.x}
          y={hover.y}
          container={panelRef.current}
        />
      ) : null}

      {menu !== null ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Media actions"
          items={menuItems}
          container={panelRef.current}
          onClose={() => setMenu(null)}
          testId="media-row-menu"
        />
      ) : null}
    </section>
  );
}
