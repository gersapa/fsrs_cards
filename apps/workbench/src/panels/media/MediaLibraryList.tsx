import type {
  MediaListItemOut,
  MediaSort,
  SortDirection,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { MediaKindIcon } from "../../media/MediaKindIcon";
import { MediaThumbnail } from "../../media/MediaThumbnail";
import type { MediaStatus } from "./mediaBinModel";
import {
  FIXED_ACTION_WIDTH,
  FIXED_CHECK_WIDTH,
  FIXED_THUMB_WIDTH,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTHS,
  columnWidth,
  fillNameWidth,
  loadColumnWidths,
  resetColumnWidth,
  saveColumnWidths,
  type MediaColumnKey,
} from "./mediaColumnWidths";
import {
  formatMediaBytes,
  formatMediaDate,
  formatMediaDateTime,
  formatMediaDimensions,
  formatMediaDuration,
  mediaKindLabel,
  mediaUsageLabel,
} from "./mediaManagerModel";
import { visibleTags } from "./mediaTags";
import styles from "./MediaPanel.module.css";

export interface MediaLibraryListProps {
  items: readonly MediaListItemOut[];
  selected: readonly string[];
  focusedId: string | null;
  sort: MediaSort;
  direction: SortDirection;
  status: MediaStatus;
  busy: boolean;
  onSort(sort: MediaSort): void;
  onToggle(id: string): void;
  onToggleAll(): void;
  onRowClick(id: string, event: MouseEvent): void;
  onRowDoubleClick(id: string): void;
  onContextMenu(item: MediaListItemOut, event: MouseEvent): void;
  onHover(item: MediaListItemOut, event: MouseEvent): void;
  onLeave(): void;
  onDelete(item: MediaListItemOut): void;
  onRestore(item: MediaListItemOut): void;
  onDragStart(item: MediaListItemOut, event: DragEvent): void;
  onKeyDown(event: KeyboardEvent): void;
}

const FLEX_COLUMNS: MediaColumnKey[] = [
  "name",
  "tags",
  "kind",
  "dimensions",
  "size",
  "created",
  "usage",
];

function SortHeader({
  column,
  label,
  sort,
  direction,
  onSort,
}: {
  column: MediaSort;
  label: string;
  sort: MediaSort;
  direction: SortDirection;
  onSort(sort: MediaSort): void;
}) {
  const active = sort === column;
  return (
    <>
      <button
        type="button"
        className={styles.sortHeader}
        onClick={() => onSort(column)}
      >
        {label}
        <span className={styles.sortMark} aria-hidden="true">
          {active ? (direction === "asc" ? "↑" : "↓") : ""}
        </span>
      </button>
    </>
  );
}

export function MediaLibraryList({
  items,
  selected,
  focusedId,
  sort,
  direction,
  status,
  busy,
  onSort,
  onToggle,
  onToggleAll,
  onRowClick,
  onRowDoubleClick,
  onContextMenu,
  onHover,
  onLeave,
  onDelete,
  onRestore,
  onDragStart,
  onKeyDown,
}: MediaLibraryListProps) {
  const selectedSet = new Set(selected);
  const allSelected =
    items.length > 0 && items.every((item) => selectedSet.has(item.media_id));
  const [widths, setWidths] = useState(loadColumnWidths);
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  const [wrapWidth, setWrapWidth] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const resizeRef = useRef<{
    key: MediaColumnKey;
    startX: number;
    startWidth: number;
  } | null>(null);

  useEffect(() => {
    const element = wrapRef.current;
    if (element === null) {
      return;
    }
    const measure = () => setWrapWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const otherWidths = FLEX_COLUMNS.filter((key) => key !== "name").reduce(
    (sum, key) => sum + columnWidth(widths, key),
    0,
  );
  const nameWidth =
    widths.name ??
    fillNameWidth(
      wrapWidth,
      otherWidths + FIXED_CHECK_WIDTH + FIXED_THUMB_WIDTH + FIXED_ACTION_WIDTH,
      MIN_COLUMN_WIDTHS.name,
    );
  const resolved: Record<MediaColumnKey, number> = {
    name: nameWidth,
    tags: columnWidth(widths, "tags"),
    kind: columnWidth(widths, "kind"),
    dimensions: columnWidth(widths, "dimensions"),
    size: columnWidth(widths, "size"),
    created: columnWidth(widths, "created"),
    usage: columnWidth(widths, "usage"),
  };
  const tableWidth =
    FIXED_CHECK_WIDTH +
    FIXED_THUMB_WIDTH +
    FIXED_ACTION_WIDTH +
    FLEX_COLUMNS.reduce((sum, key) => sum + resolved[key], 0);

  function beginResize(
    event: ReactPointerEvent<HTMLElement>,
    key: MediaColumnKey,
  ) {
    event.preventDefault();
    event.stopPropagation();
    const header = event.currentTarget.parentElement;
    resizeRef.current = {
      key,
      startX: event.clientX,
      startWidth:
        header instanceof HTMLElement
          ? header.offsetWidth
          : resolved[key],
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: ReactPointerEvent<HTMLElement>) {
    const state = resizeRef.current;
    if (!state) {
      return;
    }
    const next = Math.min(
      MAX_COLUMN_WIDTH,
      Math.max(
        MIN_COLUMN_WIDTHS[state.key],
        Math.round(state.startWidth + event.clientX - state.startX),
      ),
    );
    setWidths((current) => ({ ...current, [state.key]: next }));
  }

  function endResize(event: ReactPointerEvent<HTMLElement>) {
    if (!resizeRef.current) {
      return;
    }
    resizeRef.current = null;
    saveColumnWidths(widthsRef.current);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyResize(
    event: KeyboardEvent<HTMLElement>,
    key: MediaColumnKey,
  ) {
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      setWidths((current) => {
        const next = resetColumnWidth(current, key);
        saveColumnWidths(next);
        return next;
      });
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === "ArrowLeft" ? -16 : 16;
    setWidths((current) => {
      const next = {
        ...current,
        [key]: Math.min(
          MAX_COLUMN_WIDTH,
          Math.max(
            MIN_COLUMN_WIDTHS[key],
            (current[key] ?? resolved[key]) + delta,
          ),
        ),
      };
      saveColumnWidths(next);
      return next;
    });
  }

  function resizer(key: MediaColumnKey, label: string) {
    return (
      <span
        className={styles.columnResizer}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={`Resize ${label} column`}
        aria-valuenow={resolved[key]}
        aria-valuemin={MIN_COLUMN_WIDTHS[key]}
        aria-valuemax={MAX_COLUMN_WIDTH}
        onPointerDown={(event) => beginResize(event, key)}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onLostPointerCapture={endResize}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setWidths((current) => {
            const next = resetColumnWidth(current, key);
            saveColumnWidths(next);
            return next;
          });
        }}
        onKeyDown={(event) => keyResize(event, key)}
        onClick={(event) => event.stopPropagation()}
      />
    );
  }

  return (
    <div className={styles.tableWrap} ref={wrapRef}>
      <table
        className={styles.table}
        style={{ width: tableWidth }}
        role="grid"
        aria-multiselectable="true"
        aria-label="Media"
        onKeyDown={onKeyDown}
      >
        <colgroup>
          <col style={{ width: FIXED_CHECK_WIDTH }} />
          <col style={{ width: FIXED_THUMB_WIDTH }} />
          {FLEX_COLUMNS.map((key) => (
            <col key={key} style={{ width: resolved[key] }} />
          ))}
          <col style={{ width: FIXED_ACTION_WIDTH }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={styles.checkHeader}>
              <input
                type="checkbox"
                aria-label="Select all media on this page"
                checked={allSelected}
                onChange={onToggleAll}
              />
            </th>
            <th scope="col" aria-label="Thumbnail" />
            <th
              scope="col"
              aria-sort={
                sort === "name"
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column="name"
                label="Name"
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("name", "Name")}
            </th>
            <th scope="col">
              Tags
              {resizer("tags", "Tags")}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === "kind"
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column="kind"
                label="Kind"
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("kind", "Kind")}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === "dimensions"
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column="dimensions"
                label="Dimensions"
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("dimensions", "Dimensions")}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === "size"
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column="size"
                label="Size"
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("size", "Size")}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === (status === "recycled" ? "deleted" : "created")
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column={status === "recycled" ? "deleted" : "created"}
                label={status === "recycled" ? "Deleted" : "Created"}
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("created", status === "recycled" ? "Deleted" : "Created")}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === "usage"
                  ? direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <SortHeader
                column="usage"
                label="Usage"
                sort={sort}
                direction={direction}
                onSort={onSort}
              />
              {resizer("usage", "Usage")}
            </th>
            <th scope="col" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const selectedRow = selectedSet.has(item.media_id);
            const focused = focusedId === item.media_id;
            const tags = visibleTags(item.tags ?? []);
            return (
              <tr
                key={item.media_id}
                data-testid={`media-row-${item.media_id}`}
                aria-selected={selectedRow}
                tabIndex={focused ? 0 : -1}
                className={selectedRow ? styles.rowSelected : undefined}
                draggable={status === "active"}
                onDragStart={(event) => {
                  if (status === "active") {
                    onDragStart(item, event);
                  }
                }}
                onClick={(event) => onRowClick(item.media_id, event)}
                onDoubleClick={() => onRowDoubleClick(item.media_id)}
                onContextMenu={(event) => onContextMenu(item, event)}
                onMouseEnter={(event) => onHover(item, event)}
                onMouseLeave={onLeave}
              >
                <td className={styles.checkCell}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.original_name}`}
                    checked={selectedRow}
                    onChange={() => onToggle(item.media_id)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </td>
                <td className={styles.thumbCell}>
                  <MediaThumbnail
                    mediaId={item.media_id}
                    kind={item.kind}
                    alt={item.original_name}
                    className={styles.thumbnail}
                  />
                </td>
                <td className={styles.nameCell} title={item.original_name}>
                  {item.original_name}
                </td>
                <td className={styles.tagsCell} title={(item.tags ?? []).join(", ")}>
                  {(item.tags ?? []).length === 0 ? (
                    <span className={styles.tagsEmpty}>—</span>
                  ) : (
                    <>
                      {tags.shown.map((tag) => (
                        <span key={tag} className={styles.tagChip}>
                          {tag}
                        </span>
                      ))}
                      {tags.extra > 0 ? (
                        <span className={styles.tagChip}>+{tags.extra}</span>
                      ) : null}
                    </>
                  )}
                </td>
                <td className={styles.kindCell}>
                  <MediaKindIcon kind={item.kind} size={14} />
                  {mediaKindLabel(item.kind)}
                </td>
                <td className={styles.dimensionsCell}>
                  {item.kind === "image"
                    ? formatMediaDimensions(item.width, item.height)
                    : formatMediaDuration(item.duration_ms)}
                </td>
                <td className={styles.sizeCell}>
                  {formatMediaBytes(item.byte_size)}
                </td>
                <td
                  className={styles.createdCell}
                  title={formatMediaDateTime(
                    status === "recycled"
                      ? (item.deleted_at ?? item.created_at)
                      : item.created_at,
                  )}
                >
                  {formatMediaDate(
                    status === "recycled"
                      ? (item.deleted_at ?? item.created_at)
                      : item.created_at,
                  )}
                </td>
                <td
                  className={
                    item.usage_count > 0
                      ? styles.usageCell
                      : styles.unusedCell
                  }
                >
                  {mediaUsageLabel(item.usage_count)}
                </td>
                <td className={styles.deleteCell}>
                  {status === "recycled" ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid={`media-restore-${item.media_id}`}
                      disabled={busy}
                      title="Restore this media item to the library."
                      onClick={(event) => {
                        event.stopPropagation();
                        onRestore(item);
                      }}
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.deleteButton}
                      data-testid={`media-delete-${item.media_id}`}
                      disabled={item.usage_count > 0 || busy}
                      title={
                        item.usage_count > 0
                          ? "Used by saved notes; remove those references first."
                          : "Move this media item to the Recycle Bin"
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        onDelete(item);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
