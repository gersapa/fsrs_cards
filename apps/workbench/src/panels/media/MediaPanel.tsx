import type {
  MediaDetailOut,
  MediaKindFilter,
  MediaListItemOut,
  MediaListOut,
  MediaSort,
  MediaTagCountOut,
  MediaUsageFilter,
  SortDirection,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { mediaUrl } from "../../media/mediaSource";
import { MediaLinkViewer } from "../../media/MediaLinkViewer";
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
import { MediaConfirmDialog } from "./MediaConfirmDialog";
import { MediaDescriptionDialog } from "./MediaDescriptionDialog";
import { MediaDetailsPane } from "./MediaDetailsPane";
import { MediaHoverPreview } from "./MediaHoverPreview";
import { MediaLibraryGrid } from "./MediaLibraryGrid";
import { MediaLibraryList } from "./MediaLibraryList";
import { MediaLibraryToolbar } from "./MediaLibraryToolbar";
import { MediaRenameDialog } from "./MediaRenameDialog";
import { MediaTagManageDialog } from "./MediaTagManageDialog";
import { MediaTagSelector } from "./MediaTagSelector";
import { MediaTagsDialog } from "./MediaTagsDialog";
import {
  clampTagPaneWidth,
  loadTagPaneCollapsed,
  loadTagPaneWidth,
  saveTagPaneCollapsed,
  saveTagPaneWidth,
} from "./mediaColumnWidths";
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
  subscribeMediaLibraryPrefs,
  type MediaView,
} from "../../media/mediaPreferences";
import {
  deleteConfirmation,
  emptyConfirmation,
  mediaActionTargets,
  mediaBinActions,
  purgeConfirmation,
  type MediaStatus,
} from "./mediaBinModel";
import { writeMediaTagDrag } from "./mediaTagDrag";
import {
  clampThumbnailSize,
  resetThumbnailSize,
  stepThumbnailSize,
} from "../../media/mediaThumbnailSize";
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

type ConfirmState =
  | { kind: "delete"; ids: string[]; kept: number }
  | { kind: "purge"; ids: string[]; kept: number }
  | { kind: "delete-unused"; count: number }
  | { kind: "empty"; count: number }
  | { kind: "delete-tag"; tag: string };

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
  const [thumbnailSize, setThumbnailSize] = useState(
    initialPrefs.thumbnailSize,
  );
  const [thumbnailMax, setThumbnailMax] = useState(initialPrefs.thumbnailMax);
  const [kind, setKind] = useState<MediaKindFilter>("all");
  const [usage, setUsage] = useState<MediaUsageFilter>("all");
  const [search, setSearch] = useState("");
  const [committedQ, setCommittedQ] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState("");
  const [showAllTags, setShowAllTags] = useState(false);
  const [allTags, setAllTags] = useState<MediaTagCountOut[] | null>(null);
  const [tagPaneWidth, setTagPaneWidth] = useState(loadTagPaneWidth);
  const [tagPaneCollapsed, setTagPaneCollapsed] = useState(
    loadTagPaneCollapsed,
  );
  const [renameTarget, setRenameTarget] = useState<MediaListItemOut | null>(
    null,
  );
  const [descriptionTarget, setDescriptionTarget] =
    useState<MediaListItemOut | null>(null);
  const [tagsTarget, setTagsTarget] = useState<MediaListItemOut[] | null>(
    null,
  );
  const [manageTagsOpen, setManageTagsOpen] = useState(false);
  const [manageInitialTag, setManageInitialTag] = useState<string | null>(null);
  const [tagMenu, setTagMenu] = useState<{
    tag: string;
    x: number;
    y: number;
  } | null>(null);
  const tagPaneResizeRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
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
  const [imageViewer, setImageViewer] = useState<{
    mediaId: string;
    label: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [status, setStatus] = useState<MediaStatus>("active");
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const confirmWasOpen = useRef(false);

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
  const binActions = useMemo(
    () => mediaBinActions(pageItems, selected, status),
    [pageItems, selected, status],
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
          tags: status === "active" ? selectedTags : [],
          deleted: status === "recycled",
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
  }, [
    client,
    committedQ,
    direction,
    kind,
    offset,
    pageSize,
    selectedTags,
    sort,
    status,
    usage,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    saveMediaLibraryPrefs({
      view,
      sort,
      direction,
      pageSize,
      detailsOpen,
      thumbnailSize,
      thumbnailMax,
    });
  }, [
    detailsOpen,
    direction,
    pageSize,
    sort,
    thumbnailMax,
    thumbnailSize,
    view,
  ]);

  useEffect(
    () =>
      subscribeMediaLibraryPrefs(() => {
        const next = getMediaLibraryPrefs();
        setThumbnailSize(next.thumbnailSize);
        setThumbnailMax(next.thumbnailMax);
      }),
    [],
  );

  const refreshAllTags = useCallback(async () => {
    try {
      setAllTags(await client.listMediaTags());
    } catch {
      // Keep the last known list; the selector still uses scoped counts.
    }
  }, [client]);

  useEffect(() => {
    if (showAllTags || manageTagsOpen) {
      void refreshAllTags();
    }
  }, [manageTagsOpen, refreshAllTags, showAllTags]);

  useEffect(() => {
    if (selectedTags.length === 0 || allTags === null) {
      return;
    }
    const known = new Set(allTags.map((item) => item.tag));
    const next = selectedTags.filter((tag) => known.has(tag));
    if (next.length !== selectedTags.length) {
      setSelectedTags(next);
    }
  }, [allTags, selectedTags]);

  useEffect(() => {
    saveTagPaneCollapsed(tagPaneCollapsed);
  }, [tagPaneCollapsed]);

  useEffect(() => {
    const element = panelRef.current;
    if (element === null) {
      return;
    }
    const handleZoom = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setThumbnailSize((current) =>
          stepThumbnailSize(current, thumbnailMax, 1),
        );
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setThumbnailSize((current) =>
          stepThumbnailSize(current, thumbnailMax, -1),
        );
      } else if (event.key === "0") {
        event.preventDefault();
        setThumbnailSize(resetThumbnailSize(thumbnailMax));
      }
    };
    element.addEventListener("keydown", handleZoom);
    return () => element.removeEventListener("keydown", handleZoom);
  }, [thumbnailMax]);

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
        .getMedia(activeDetailId, {
          signal: controller.signal,
          includeDeleted: status === "recycled",
        })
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
  }, [activeDetailId, client, detailsOpen, selected.length, status]);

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

  useEffect(() => {
    const wasOpen = confirmWasOpen.current;
    confirmWasOpen.current = confirmState !== null;
    if (wasOpen && confirmState === null) {
      const id = focusedId ?? selected[0];
      if (id !== undefined) {
        focusElement(id);
      }
    }
  }, [confirmState, focusedId, selected]);

  const clearHover = useCallback(() => {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    releaseHoverPreviewOwner(previewOwner);
    setHover(null);
  }, [previewOwner]);

  /** Escape dismisses a hover preview even when the list/grid is not focused. */
  useEffect(() => {
    if (!hover) {
      return;
    }
    const win = ownerWindowOf(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        clearHover();
      }
    };
    win.document.addEventListener("keydown", onKeyDown);
    return () => {
      win.document.removeEventListener("keydown", onKeyDown);
    };
  }, [clearHover, hover]);

  function resetNavigation() {
    setSelected([]);
    setAnchorId(null);
    setFocusedId(null);
    setOffset(0);
  }

  function changeStatus(next: MediaStatus) {
    if (next === status || busy) {
      return;
    }
    setStatus(next);
    setSort(next === "recycled" ? "deleted" : "created");
    setDirection("desc");
    setKind("all");
    setUsage("all");
    setSearch("");
    setCommittedQ("");
    setSelectedTags([]);
    setTagFilter("");
    setShowAllTags(false);
    setOffset(0);
    setSelected([]);
    setAnchorId(null);
    setFocusedId(null);
    setDetail(null);
    setDetailError(null);
    setDetailsOpen(false);
    clearHover();
    setMenu(null);
    setConfirmState(null);
    setRenameTarget(null);
    setTagsTarget(null);
    setManageTagsOpen(false);
    setTagMenu(null);
  }

  function changeKind(next: MediaKindFilter) {
    setKind(next);
    resetNavigation();
  }

  function changeUsage(next: MediaUsageFilter) {
    setUsage(next);
    resetNavigation();
  }

  function changeTags(next: string[]) {
    setSelectedTags([...new Set(next)].sort());
    resetNavigation();
  }

  function toggleTag(tag: string, event: MouseEvent) {
    if (event.shiftKey && selectedTags.length > 0) {
      changeTags(selectedTags.includes(tag) ? selectedTags : [...selectedTags, tag]);
      return;
    }
    changeTags(
      selectedTags.includes(tag)
        ? selectedTags.filter((value) => value !== tag)
        : [...selectedTags, tag],
    );
  }

  function zoomThumbnails(delta: 1 | -1) {
    setThumbnailSize((current) =>
      stepThumbnailSize(current, thumbnailMax, delta),
    );
  }

  function startTagPaneResize(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    tagPaneResizeRef.current = {
      startX: event.clientX,
      startWidth: tagPaneWidth,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveTagPaneResize(event: ReactPointerEvent<HTMLElement>) {
    const state = tagPaneResizeRef.current;
    if (!state) {
      return;
    }
    setTagPaneWidth(
      clampTagPaneWidth(state.startWidth + event.clientX - state.startX),
    );
  }

  function endTagPaneResize(event: ReactPointerEvent<HTMLElement>) {
    if (!tagPaneResizeRef.current) {
      return;
    }
    tagPaneResizeRef.current = null;
    saveTagPaneWidth(tagPaneWidth);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyTagPaneResize(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === "Home") {
      event.preventDefault();
      setTagPaneWidth(200);
      saveTagPaneWidth(200);
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    const next = clampTagPaneWidth(
      tagPaneWidth + (event.key === "ArrowLeft" ? -16 : 16),
    );
    setTagPaneWidth(next);
    saveTagPaneWidth(next);
  }

  function startMediaDrag(item: MediaListItemOut, event: DragEvent) {
    const ids = selected.includes(item.media_id) ? selected : [item.media_id];
    if (!selected.includes(item.media_id)) {
      setSelected([item.media_id]);
      setFocusedId(item.media_id);
    }
    writeMediaTagDrag(event.dataTransfer, ids);
  }

  function openDetailsTags() {
    const targets =
      selected.length > 1
        ? pageItems.filter((item) => selected.includes(item.media_id))
        : detail === null
          ? []
          : pageItems.filter((item) => item.media_id === detail.media_id);
    if (targets.length > 0) {
      setTagsTarget(targets);
    }
  }

  function openTagMenu(tag: string, event: MouseEvent) {
    event.preventDefault();
    setTagMenu({ tag, x: event.clientX, y: event.clientY });
  }

  function openTagRename(tag: string) {
    setManageInitialTag(tag);
    setManageTagsOpen(true);
    setTagMenu(null);
  }

  async function dropTag(
    tag: string,
    mediaIds: readonly string[],
    remove: boolean,
  ) {
    try {
      await client.bulkTagMedia({
        media_ids: [...mediaIds],
        add: remove ? [] : [tag],
        remove: remove ? [tag] : [],
      });
      hint(
        remove
          ? `Removed “${tag}” from ${mediaIds.length} selected media item(s).`
          : `Added “${tag}” to ${mediaIds.length} selected media item(s).`,
      );
      void refreshAllTags();
      events.emit("media.changed", {
        mediaIds: [...mediaIds],
        deleted: false,
      });
    } catch (caught) {
      hint(
        caught instanceof Error ? caught.message : "Could not update the tag.",
      );
    }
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

  function handleKeyDown(event: ReactKeyboardEvent, gridColumns?: number) {
    const command = event.ctrlKey || event.metaKey;
    if (event.key === "F2") {
      const item = pageItems.find((entry) => entry.media_id === focusedId);
      if (
        item &&
        status === "active" &&
        menu === null &&
        confirmState === null &&
        tagMenu === null
      ) {
        event.preventDefault();
        setRenameTarget(item);
      }
      return;
    }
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
      if (menu !== null || confirmState !== null || tagMenu !== null) {
        return;
      }
      requestDeleteTargets();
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

  function requestDelete(items: readonly MediaListItemOut[]) {
    if (busy) {
      return;
    }
    const deletable = items.filter((item) => item.usage_count === 0);
    const kept = items.length - deletable.length;
    if (deletable.length === 0) {
      hint(
        items.length === 1
          ? "This media item is used by a note. Remove the reference first."
          : "Every selected media item is used by a note. Remove those references first.",
      );
      return;
    }
    setConfirmState({
      kind: "delete",
      ids: deletable.map((item) => item.media_id),
      kept,
    });
  }

  function requestPurge(items: readonly MediaListItemOut[]) {
    if (busy || items.length === 0) {
      return;
    }
    setConfirmState({
      kind: "purge",
      ids: items.map((item) => item.media_id),
      kept: items.filter((item) => item.usage_count > 0).length,
    });
  }

  function requestDeleteUnused() {
    const count = page?.unused_count ?? 0;
    if (busy || count === 0) {
      return;
    }
    setConfirmState({ kind: "delete-unused", count });
  }

  function requestEmpty() {
    const count = page?.recycled_count ?? 0;
    if (busy || count === 0) {
      return;
    }
    setConfirmState({ kind: "empty", count });
  }

  function requestDeleteTargets() {
    const targets = mediaActionTargets(pageItems, selected, focusedId);
    if (targets.length === 0) {
      return;
    }
    if (status === "recycled") {
      requestPurge(targets);
    } else {
      requestDelete(targets);
    }
  }

  function requestDeleteTag(tag: string) {
    setTagMenu(null);
    setConfirmState({ kind: "delete-tag", tag });
  }

  async function performDelete(ids: readonly string[]) {
    if (ids.length === 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.bulkDeleteMedia([...ids]);
      if (result.deleted.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.deleted,
          deleted: false,
        });
        hint(
          `Moved ${result.deleted.length} media item${
            result.deleted.length === 1 ? "" : "s"
          } to the Recycle Bin.`,
        );
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
      if (result.missing.length > 0) {
        hint(`${result.missing.length} item(s) were already gone.`);
      }
      setSelected([]);
      setConfirmState(null);
    } catch (caught) {
      hint(
        caught instanceof Error
          ? caught.message
          : "Could not move media to the Recycle Bin.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function performPurge(ids: readonly string[]) {
    if (ids.length === 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.purgeMedia([...ids]);
      if (result.purged.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.purged,
          deleted: true,
        });
        hint(
          `Permanently deleted ${result.purged.length} media item${
            result.purged.length === 1 ? "" : "s"
          }.`,
        );
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
      if (result.missing.length > 0) {
        hint(`${result.missing.length} item(s) were no longer in the bin.`);
      }
      setSelected([]);
      setConfirmState(null);
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not delete media.");
    } finally {
      setBusy(false);
    }
  }

  async function performRestore(ids: readonly string[]) {
    if (ids.length === 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.restoreMedia([...ids]);
      if (result.restored.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.restored,
          deleted: false,
        });
        hint(
          `Restored ${result.restored.length} media item${
            result.restored.length === 1 ? "" : "s"
          } to the library.`,
        );
      }
      if (result.missing.length > 0) {
        hint(`${result.missing.length} item(s) were no longer in the bin.`);
      }
      setSelected([]);
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not restore media.");
    } finally {
      setBusy(false);
    }
  }

  async function performEmpty() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.emptyMediaRecycle();
      if (result.purged.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.purged,
          deleted: true,
        });
        hint(
          `Emptied the Recycle Bin: ${result.purged.length} media item${
            result.purged.length === 1 ? "" : "s"
          } deleted permanently.`,
        );
      } else {
        hint("The Recycle Bin had nothing to delete.");
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
      setSelected([]);
      setConfirmState(null);
    } catch (caught) {
      hint(
        caught instanceof Error
          ? caught.message
          : "Could not empty the Recycle Bin.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function performDeleteUnused() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await client.deleteUnusedMedia({
        kind,
        q: committedQ,
        tags: selectedTags,
      });
      if (result.deleted.length > 0) {
        events.emit("media.changed", {
          mediaIds: result.deleted,
          deleted: false,
        });
        hint(
          `Moved ${result.deleted.length} unused media item${
            result.deleted.length === 1 ? "" : "s"
          } to the Recycle Bin.`,
        );
      }
      if (result.in_use.length > 0) {
        hint(`${result.in_use.length} item(s) are in use and were kept.`);
      }
      setSelected([]);
      setConfirmState(null);
    } catch (caught) {
      hint(caught instanceof Error ? caught.message : "Could not delete media.");
    } finally {
      setBusy(false);
    }
  }

  async function performDeleteTag(tag: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await client.deleteMediaTag({ tag });
      setSelectedTags((current) => current.filter((value) => value !== tag));
      void refreshAllTags();
      events.emit("media.changed", { mediaIds: [], deleted: false });
      hint(`Deleted the tag “${tag}”.`);
      setConfirmState(null);
    } catch (caught) {
      hint(
        caught instanceof Error ? caught.message : "Could not delete the tag.",
      );
    } finally {
      setBusy(false);
    }
  }

  function runConfirmed() {
    if (confirmState === null || busy) {
      return;
    }
    switch (confirmState.kind) {
      case "delete":
        void performDelete(confirmState.ids);
        return;
      case "purge":
        void performPurge(confirmState.ids);
        return;
      case "delete-unused":
        void performDeleteUnused();
        return;
      case "empty":
        void performEmpty();
        return;
      case "delete-tag":
        void performDeleteTag(confirmState.tag);
        return;
    }
  }

  const bounds = pageBounds(page?.total ?? 0, offset, pageSize);
  const total = page?.total ?? 0;
  const canPrevious = offset > 0;
  const canNext = offset + pageSize < total;
  const emptyMessage =
    status === "recycled"
      ? committedQ !== "" || kind !== "all"
        ? "No Recycle Bin items match these filters."
        : "The Recycle Bin is empty. Deleted media can be restored from here."
      : committedQ !== "" ||
          usage !== "all" ||
          kind !== "all" ||
          selectedTags.length > 0
        ? "No media matches these filters."
        : "No media yet. Insert an image, video, or audio file from the note editor.";

  function targetsFor(item: MediaListItemOut): MediaListItemOut[] {
    const chosen = pageItems.filter((entry) =>
      selected.includes(entry.media_id),
    );
    return chosen.some((entry) => entry.media_id === item.media_id)
      ? chosen
      : [item];
  }

  const menuItems: ContextMenuItem[] = menu
    ? [
        {
          label: "Show details",
          onSelect: () => setDetailsOpen(true),
        },
        ...(status === "active"
          ? [
              {
                label: "Rename…",
                title: "F2",
                disabled: selected.length > 1,
                onSelect: () => setRenameTarget(menu.item),
              },
              {
                label: "Edit tags…",
                onSelect: () =>
                  setTagsTarget(
                    selected.length > 1
                      ? pageItems.filter((item) =>
                          selected.includes(item.media_id),
                        )
                      : [menu.item],
                  ),
              },
            ]
          : [
              {
                label: "Restore",
                onSelect: () =>
                  void performRestore(
                    targetsFor(menu.item).map((item) => item.media_id),
                  ),
              },
            ]),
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
        status === "active"
          ? {
              label: "Move to Recycle Bin…",
              danger: true,
              disabled: menu.item.usage_count > 0,
              onSelect: () => requestDelete(targetsFor(menu.item)),
            }
          : {
              label: "Delete permanently…",
              danger: true,
              disabled: menu.item.usage_count > 0,
              onSelect: () => requestPurge(targetsFor(menu.item)),
            },
      ]
    : [];

  const confirmation =
    confirmState === null
      ? null
      : confirmState.kind === "delete"
        ? deleteConfirmation(confirmState.ids.length, confirmState.kept)
        : confirmState.kind === "purge"
          ? purgeConfirmation(confirmState.ids.length, confirmState.kept)
          : confirmState.kind === "empty"
            ? emptyConfirmation(confirmState.count)
            : confirmState.kind === "delete-unused"
              ? {
                  title: `Move ${confirmState.count} unused media item${
                    confirmState.count === 1 ? "" : "s"
                  } to the Recycle Bin?`,
                  message:
                    "They match the current type, search, and tag filters and are unused. You can restore them until they are permanently deleted.",
                  confirmLabel:
                    confirmState.count === 1
                      ? "Move to Recycle Bin"
                      : `Move ${confirmState.count}`,
                }
              : {
                  title: `Delete the tag “${confirmState.tag}”?`,
                  message:
                    "The tag is removed from every media item that uses it. The items stay in the library or Recycle Bin.",
                  confirmLabel: "Delete tag",
                };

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
        status={status}
        recycledCount={page?.recycled_count ?? 0}
        canRestore={binActions.restorableIds.length > 0}
        canPurge={binActions.purgeableIds.length > 0}
        unusedCount={page?.unused_count ?? 0}
        thumbnailSize={thumbnailSize}
        thumbnailMax={thumbnailMax}
        tagPaneCollapsed={tagPaneCollapsed}
        selectedTags={selectedTags}
        onStatus={changeStatus}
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
        onThumbnailSize={(value) =>
          setThumbnailSize(clampThumbnailSize(value, thumbnailMax))
        }
        onToggleTagPane={() => setTagPaneCollapsed((value) => !value)}
        onClearTags={() => changeTags([])}
        onRefresh={() => void load()}
        onDeleteUnused={requestDeleteUnused}
        onRestore={() => void performRestore(binActions.restorableIds)}
        onPurge={() => {
          const targets = pageItems.filter((item) =>
            binActions.purgeableIds.includes(item.media_id),
          );
          requestPurge(targets);
        }}
        onEmpty={requestEmpty}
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
        {!tagPaneCollapsed && status === "active" ? (
          <>
            <MediaTagSelector
              tags={page?.tag_counts ?? []}
              allTags={allTags}
              showAll={showAllTags}
              filter={tagFilter}
              selected={selectedTags}
              width={tagPaneWidth}
              onFilter={setTagFilter}
              onShowAll={setShowAllTags}
              onToggleTag={toggleTag}
              onManage={() => {
                setManageInitialTag(null);
                setManageTagsOpen(true);
              }}
              onContextMenu={openTagMenu}
              onDropTag={(tag, ids, remove) => void dropTag(tag, ids, remove)}
            />
            <div
              className={styles.tagPaneResizer}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize tag pane"
              aria-valuenow={tagPaneWidth}
              aria-valuemin={160}
              aria-valuemax={320}
              tabIndex={0}
              onPointerDown={startTagPaneResize}
              onPointerMove={moveTagPaneResize}
              onPointerUp={endTagPaneResize}
              onLostPointerCapture={endTagPaneResize}
              onKeyDown={keyTagPaneResize}
              onDoubleClick={() => {
                setTagPaneWidth(200);
                saveTagPaneWidth(200);
              }}
            />
          </>
        ) : null}
        <div className={styles.content}>
          {error !== null && page === null ? null : loading && page === null ? (
            <p className={styles.notice}>Loading media…</p>
          ) : pageItems.length === 0 ? (
            <div className={styles.empty} data-testid="media-empty">
              <p>{emptyMessage}</p>
              {committedQ !== "" ||
              usage !== "all" ||
              kind !== "all" ||
              selectedTags.length > 0 ? (
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => {
                    setKind("all");
                    setUsage("all");
                    setSelectedTags([]);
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
              status={status}
              busy={busy}
              onSort={changeSort}
              onToggle={handleToggle}
              onToggleAll={handleToggleAll}
              onRowClick={handleRowClick}
              onRowDoubleClick={() => setDetailsOpen(true)}
              onContextMenu={openMenu}
              onHover={showHover}
              onLeave={clearHover}
              onDelete={(item) => requestDelete([item])}
              onRestore={(item) => void performRestore([item.media_id])}
              onDragStart={startMediaDrag}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <MediaLibraryGrid
              items={pageItems}
              selected={selected}
              focusedId={focusedId}
              status={status}
              busy={busy}
              thumbnailSize={thumbnailSize}
              onToggle={handleToggle}
              onItemClick={handleRowClick}
              onItemDoubleClick={() => setDetailsOpen(true)}
              onContextMenu={openMenu}
              onHover={showHover}
              onLeave={clearHover}
              onDelete={(item) => requestDelete([item])}
              onRestore={(item) => void performRestore([item.media_id])}
              onDragStart={startMediaDrag}
              onThumbnailZoom={zoomThumbnails}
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
                : status === "active"
                  ? `${page?.unused_count ?? 0} unused`
                  : `${page?.recycled_count ?? 0} in Recycle Bin`}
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
            status={status}
            loading={detailLoading}
            error={detailError}
            onRetry={() => {
              if (activeDetailId !== null) {
                setDetailError(null);
                setDetailLoading(true);
                client
                  .getMedia(activeDetailId, {
                    includeDeleted: status === "recycled",
                  })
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
            onRename={() => {
              const item = detail
                ? pageItems.find((entry) => entry.media_id === detail.media_id)
                : undefined;
              if (item) {
                setRenameTarget(item);
              }
            }}
            onEditTags={openDetailsTags}
            onEditDescription={() => {
              const item = detail
                ? pageItems.find((entry) => entry.media_id === detail.media_id)
                : undefined;
              if (item) {
                setDescriptionTarget(item);
              }
            }}
            onOpenNote={(noteId) =>
              events.emit("note.editRequested", { noteId })
            }
            onOpenImage={(mediaId, label) =>
              setImageViewer({ mediaId, label })
            }
            onCopyReference={(mediaId) =>
              void copyText(mediaUrl(mediaId), "Reference")
            }
            onDelete={() => {
              if (selected.length > 1) {
                requestDelete(
                  pageItems.filter((item) =>
                    selected.includes(item.media_id),
                  ),
                );
              } else if (detail !== null) {
                requestDelete([detail]);
              }
            }}
            onRestore={() => {
              const ids =
                selected.length > 1
                  ? selected
                  : detail === null
                    ? []
                    : [detail.media_id];
              void performRestore(ids);
            }}
            onPurge={() => {
              const targets =
                selected.length > 1
                  ? pageItems.filter((item) =>
                      selected.includes(item.media_id),
                    )
                  : detail === null
                    ? []
                    : [detail];
              requestPurge(targets);
            }}
          />
        ) : null}
      </div>

      {renameTarget !== null ? (
        <MediaRenameDialog
          client={client}
          item={renameTarget}
          detail={detail}
          container={panelRef.current}
          onOpenNote={(noteId) => {
            setRenameTarget(null);
            events.emit("note.editRequested", { noteId });
          }}
          onClose={() => setRenameTarget(null)}
          onRenamed={(updated) => {
            setPage((current) =>
              current === null
                ? current
                : {
                    ...current,
                    items: current.items.map((item) =>
                      item.media_id === updated.media_id
                        ? {
                            ...item,
                            original_name: updated.original_name,
                            tags: updated.tags ?? [],
                          }
                        : item,
                    ),
                  },
            );
            setDetail(updated);
            clearHover();
            setRenameTarget(null);
            void refreshAllTags();
            events.emit("media.changed", {
              mediaIds: [updated.media_id],
              deleted: false,
            });
            hint(`Renamed to “${updated.original_name}”.`);
          }}
        />
      ) : null}

      {descriptionTarget !== null ? (
        <MediaDescriptionDialog
          client={client}
          item={descriptionTarget}
          detail={detail}
          container={panelRef.current}
          onClose={() => setDescriptionTarget(null)}
          onSaved={(updated) => {
            setPage((current) =>
              current === null
                ? current
                : {
                    ...current,
                    items: current.items.map((item) =>
                      item.media_id === updated.media_id
                        ? { ...item, description: updated.description }
                        : item,
                    ),
                  },
            );
            setDetail(updated);
            setDescriptionTarget(null);
            events.emit("media.changed", {
              mediaIds: [updated.media_id],
              deleted: false,
            });
            hint("Description saved.");
          }}
        />
      ) : null}

      {tagsTarget !== null ? (
        <MediaTagsDialog
          client={client}
          items={tagsTarget}
          allTags={allTags ?? page?.tag_counts ?? []}
          container={panelRef.current}
          onClose={() => setTagsTarget(null)}
          onSaved={() => {
            const ids = tagsTarget.map((item) => item.media_id);
            setTagsTarget(null);
            clearHover();
            void refreshAllTags();
            events.emit("media.changed", {
              mediaIds: ids,
              deleted: false,
            });
            if (detailsOpen && activeDetailId !== null) {
              client
                .getMedia(activeDetailId, {
                  includeDeleted: status === "recycled",
                })
                .then(setDetail)
                .catch(() => undefined);
            }
          }}
        />
      ) : null}

      {manageTagsOpen ? (
        <MediaTagManageDialog
          client={client}
          tags={allTags ?? page?.tag_counts ?? []}
          initialTag={manageInitialTag ?? undefined}
          container={panelRef.current}
          onClose={() => setManageTagsOpen(false)}
          onChanged={() => {
            void refreshAllTags();
            events.emit("media.changed", { mediaIds: [], deleted: false });
          }}
        />
      ) : null}

      {tagMenu !== null ? (
        <ContextMenu
          x={tagMenu.x}
          y={tagMenu.y}
          label="Tag actions"
          container={panelRef.current}
          testId="media-tag-menu"
          onClose={() => setTagMenu(null)}
          items={[
            {
              label: "Filter by this tag",
              onSelect: () =>
                changeTags(
                  selectedTags.includes(tagMenu.tag)
                    ? selectedTags
                    : [...selectedTags, tagMenu.tag],
                ),
            },
            {
              label: "Apply to selection",
              disabled: selected.length === 0,
              onSelect: () => void dropTag(tagMenu.tag, selected, false),
            },
            {
              label: "Remove from selection",
              disabled: selected.length === 0,
              onSelect: () => void dropTag(tagMenu.tag, selected, true),
            },
            {
              label: "Rename tag…",
              onSelect: () => openTagRename(tagMenu.tag),
            },
            {
              label: "Delete tag…",
              danger: true,
              onSelect: () => requestDeleteTag(tagMenu.tag),
            },
          ]}
        />
      ) : null}

      {confirmation !== null && confirmState !== null ? (
        <MediaConfirmDialog
          confirmation={confirmation}
          busy={busy}
          danger={
            confirmState.kind === "purge" ||
            confirmState.kind === "empty" ||
            confirmState.kind === "delete-tag"
          }
          testIdPrefix={`media-${confirmState.kind}`}
          container={panelRef.current}
          onCancel={() => setConfirmState(null)}
          onConfirm={runConfirmed}
        />
      ) : null}

      {imageViewer !== null ? (
        <MediaLinkViewer
          mediaId={imageViewer.mediaId}
          label={imageViewer.label}
          container={panelRef.current}
          onClose={() => setImageViewer(null)}
        />
      ) : null}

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
