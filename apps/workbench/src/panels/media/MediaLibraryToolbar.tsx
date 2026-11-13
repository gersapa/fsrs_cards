import type {
  MediaKindCountsOut,
  MediaKindFilter,
  MediaSort,
  MediaUsageFilter,
  SortDirection,
} from "@fsrs-cards/api-client";

import { HelpButton } from "../../shell/HelpButton";
import type { MediaStatus } from "./mediaBinModel";
import type { MediaView } from "../../media/mediaPreferences";
import {
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SLIDER_STEP,
} from "../../media/mediaThumbnailSize";
import styles from "./MediaPanel.module.css";

const KIND_TABS: { id: MediaKindFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "audio", label: "Audio" },
  { id: "video", label: "Video" },
];

const SORTS: { id: MediaSort; label: string }[] = [
  { id: "created", label: "Created" },
  { id: "deleted", label: "Deleted" },
  { id: "name", label: "Name" },
  { id: "kind", label: "Kind" },
  { id: "size", label: "Size" },
  { id: "usage", label: "Usage" },
  { id: "dimensions", label: "Dimensions" },
];

export interface MediaLibraryToolbarProps {
  kind: MediaKindFilter;
  usage: MediaUsageFilter;
  search: string;
  view: MediaView;
  sort: MediaSort;
  direction: SortDirection;
  pageSize: 25 | 50 | 100;
  counts: MediaKindCountsOut | null;
  loading: boolean;
  busy: boolean;
  status: MediaStatus;
  recycledCount: number;
  canRestore: boolean;
  canPurge: boolean;
  unusedCount: number;
  thumbnailSize: number;
  thumbnailMax: number;
  tagPaneCollapsed: boolean;
  selectedTags: readonly string[];
  onStatus(status: MediaStatus): void;
  onKind(kind: MediaKindFilter): void;
  onUsage(usage: MediaUsageFilter): void;
  onSearch(value: string): void;
  onCommitSearch(): void;
  onView(view: MediaView): void;
  onSort(sort: MediaSort): void;
  onDirection(): void;
  onPageSize(size: 25 | 50 | 100): void;
  onThumbnailSize(value: number): void;
  onToggleTagPane(): void;
  onClearTags(): void;
  onRefresh(): void;
  onDeleteUnused(): void;
  onRestore(): void;
  onPurge(): void;
  onEmpty(): void;
}

export function MediaLibraryToolbar({
  kind,
  usage,
  search,
  view,
  sort,
  direction,
  pageSize,
  counts,
  loading,
  busy,
  status,
  recycledCount,
  canRestore,
  canPurge,
  unusedCount,
  thumbnailSize,
  thumbnailMax,
  tagPaneCollapsed,
  selectedTags,
  onStatus,
  onKind,
  onUsage,
  onSearch,
  onCommitSearch,
  onView,
  onSort,
  onDirection,
  onPageSize,
  onThumbnailSize,
  onToggleTagPane,
  onClearTags,
  onRefresh,
  onDeleteUnused,
  onRestore,
  onPurge,
  onEmpty,
}: MediaLibraryToolbarProps) {
  const recycled = status === "recycled";
  const sorts = SORTS.filter((option) =>
    recycled ? option.id !== "created" : option.id !== "deleted",
  );

  return (
    <div className={styles.toolbar}>
      <div className={styles.toolbarRow}>
        <div className={styles.segmented} role="group" aria-label="Media location">
          <button
            type="button"
            className={styles.segment}
            aria-pressed={!recycled}
            data-testid="media-view-library"
            onClick={() => onStatus("active")}
          >
            Library
          </button>
          <button
            type="button"
            className={styles.segment}
            aria-pressed={recycled}
            data-testid="media-view-recycle-bin"
            onClick={() => onStatus("recycled")}
          >
            Recycle Bin ({recycledCount})
          </button>
        </div>
        {recycled ? (
          <>
            <button
              type="button"
              className={styles.button}
              data-testid="media-bin-restore"
              onClick={onRestore}
              disabled={!canRestore || busy}
              title="Restore the selected media items to the library."
            >
              Restore
            </button>
            <button
              type="button"
              className={styles.deleteButton}
              data-testid="media-bin-purge"
              onClick={onPurge}
              disabled={!canPurge || busy}
              title="Permanently delete the selected unused media items."
            >
              Delete permanently…
            </button>
            <button
              type="button"
              className={styles.button}
              data-testid="media-bin-empty"
              onClick={onEmpty}
              disabled={recycledCount === 0 || busy}
            >
              Empty Recycle Bin…
            </button>
          </>
        ) : null}
        <span className={styles.toolbarSpacer} />
      </div>

      <div className={styles.kindTabs} role="tablist" aria-label="Media type">
        {KIND_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={kind === tab.id}
            className={styles.kindTab}
            onClick={() => onKind(tab.id)}
          >
            {tab.label}
            <span className={styles.kindCount}>
              {counts === null
                ? ""
                : tab.id === "all"
                  ? counts.all
                  : counts[tab.id]}
            </span>
          </button>
        ))}
      </div>

      <div className={styles.toolbarRow}>
        <input
          className={styles.searchInput}
          type="search"
          value={search}
          placeholder="Search names and tags"
          aria-label="Search media names and tags"
          onChange={(event) => onSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onCommitSearch();
            }
          }}
        />
        {search !== "" ? (
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Clear search"
            title="Clear search"
            onClick={() => onSearch("")}
          >
            ×
          </button>
        ) : null}

        {!recycled ? (
          <select
            className={styles.select}
            aria-label="Usage filter"
            value={usage}
            onChange={(event) =>
              onUsage(event.target.value as MediaUsageFilter)
            }
          >
            <option value="all">All usage</option>
            <option value="used">Used</option>
            <option value="unused">Unused</option>
          </select>
        ) : null}

        <div className={styles.segmented} role="group" aria-label="View mode">
          <button
            type="button"
            className={styles.segment}
            aria-pressed={view === "list"}
            onClick={() => onView("list")}
          >
            List
          </button>
          <button
            type="button"
            className={styles.segment}
            aria-pressed={view === "grid"}
            onClick={() => onView("grid")}
          >
            Thumbnails
          </button>
        </div>

        {!recycled ? (
          <button
            type="button"
            className={styles.button}
            aria-pressed={!tagPaneCollapsed}
            onClick={onToggleTagPane}
          >
            Tags
          </button>
        ) : null}

        {view === "grid" ? (
          <label className={styles.thumbnailSize}>
            Thumbnail size
            <input
              type="range"
              aria-label="Thumbnail size"
              aria-valuetext={`${thumbnailSize} px`}
              min={MIN_THUMBNAIL_SIZE}
              max={thumbnailMax}
              step={THUMBNAIL_SLIDER_STEP}
              value={thumbnailSize}
              onChange={(event) => onThumbnailSize(Number(event.target.value))}
            />
          </label>
        ) : null}
      </div>

      {!recycled && selectedTags.length > 0 ? (
        <div className={styles.toolbarRow} aria-label="Selected tag filters">
          {selectedTags.map((tag) => (
            <span key={tag} className={styles.tagChip}>
              {tag}
            </span>
          ))}
          <button
            type="button"
            className={styles.linkButton}
            onClick={onClearTags}
          >
            Clear tags
          </button>
        </div>
      ) : null}

      <div className={styles.toolbarRow}>
        <select
          className={styles.select}
          aria-label="Sort media"
          value={sort}
          onChange={(event) => onSort(event.target.value as MediaSort)}
        >
          {sorts.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={
            direction === "asc" ? "Sort descending" : "Sort ascending"
          }
          title={
            direction === "asc" ? "Ascending; click for descending" : "Descending; click for ascending"
          }
          onClick={onDirection}
        >
          {direction === "asc" ? "↑" : "↓"}
        </button>

        <select
          className={styles.select}
          aria-label="Media per page"
          value={pageSize}
          onChange={(event) =>
            onPageSize(Number(event.target.value) as 25 | 50 | 100)
          }
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>

        <button
          type="button"
          className={styles.button}
          onClick={onRefresh}
          disabled={loading || busy}
        >
          Refresh
        </button>
        {!recycled ? (
          <button
            type="button"
            className={styles.button}
            data-testid="media-delete-unused"
            onClick={onDeleteUnused}
            disabled={unusedCount === 0 || busy}
            title={
              unusedCount === 0
                ? "Every media item is used by a note."
                : `Move ${unusedCount} unused item(s) matching this type and search to the Recycle Bin.`
            }
          >
            Move unused to Recycle Bin ({unusedCount})
          </button>
        ) : null}
        <span className={styles.toolbarSpacer} />
        <HelpButton
          topic="media"
          subject="the Media Library"
          hint="Filter, sort, preview, and clean up the media stored in this library."
        />
      </div>
    </div>
  );
}
