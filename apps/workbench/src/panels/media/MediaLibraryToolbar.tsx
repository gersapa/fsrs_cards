import type {
  MediaKindCountsOut,
  MediaKindFilter,
  MediaSort,
  MediaUsageFilter,
  SortDirection,
} from "@fsrs-cards/api-client";

import { HelpButton } from "../../shell/HelpButton";
import type { MediaView } from "./mediaPreferences";
import {
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SLIDER_STEP,
} from "./mediaThumbnailSize";
import styles from "./MediaPanel.module.css";

const KIND_TABS: { id: MediaKindFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "audio", label: "Audio" },
  { id: "video", label: "Video" },
];

const SORTS: { id: MediaSort; label: string }[] = [
  { id: "created", label: "Created" },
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
  unusedCount: number;
  thumbnailSize: number;
  thumbnailMax: number;
  tagPaneCollapsed: boolean;
  selectedTags: readonly string[];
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
  unusedCount,
  thumbnailSize,
  thumbnailMax,
  tagPaneCollapsed,
  selectedTags,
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
}: MediaLibraryToolbarProps) {
  return (
    <div className={styles.toolbar}>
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

        <button
          type="button"
          className={styles.button}
          aria-pressed={!tagPaneCollapsed}
          onClick={onToggleTagPane}
        >
          Tags
        </button>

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

      {selectedTags.length > 0 ? (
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
          {SORTS.map((option) => (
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
        <button
          type="button"
          className={styles.button}
          data-testid="media-delete-unused"
          onClick={onDeleteUnused}
          disabled={unusedCount === 0 || busy}
          title={
            unusedCount === 0
              ? "Every media item is used by a note."
              : `Delete ${unusedCount} unused item(s) matching this type and search.`
          }
        >
          Delete unused ({unusedCount})
        </button>
        <span className={styles.toolbarSpacer} />
        <HelpButton
          topic="media"
          subject="the Media Library"
          hint="Filter, sort, preview, and clean up the images stored in this library."
        />
      </div>
    </div>
  );
}
