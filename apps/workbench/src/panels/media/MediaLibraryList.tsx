import type {
  MediaListItemOut,
  MediaSort,
  SortDirection,
} from "@fsrs-cards/api-client";
import type { KeyboardEvent, MouseEvent } from "react";

import { MediaKindIcon } from "../../media/MediaKindIcon";
import { MediaThumbnail } from "../../media/MediaThumbnail";
import {
  formatMediaBytes,
  formatMediaDate,
  formatMediaDateTime,
  formatMediaDimensions,
  formatMediaDuration,
  mediaKindLabel,
  mediaUsageLabel,
} from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export interface MediaLibraryListProps {
  items: readonly MediaListItemOut[];
  selected: readonly string[];
  focusedId: string | null;
  sort: MediaSort;
  direction: SortDirection;
  busy: boolean;
  onSort(sort: MediaSort): void;
  onToggle(id: string): void;
  onToggleAll(): void;
  onRowClick(id: string, event: MouseEvent): void;
  onRowDoubleClick(id: string): void;
  onContextMenu(
    item: MediaListItemOut,
    event: MouseEvent,
  ): void;
  onHover(item: MediaListItemOut, event: MouseEvent): void;
  onLeave(): void;
  onDelete(item: MediaListItemOut): void;
  onKeyDown(event: KeyboardEvent): void;
}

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
    <th
      scope="col"
      aria-sort={
        active
          ? direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
    >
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
    </th>
  );
}

export function MediaLibraryList({
  items,
  selected,
  focusedId,
  sort,
  direction,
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
  onKeyDown,
}: MediaLibraryListProps) {
  const selectedSet = new Set(selected);
  const allSelected =
    items.length > 0 && items.every((item) => selectedSet.has(item.media_id));

  return (
    <div className={styles.tableWrap}>
      <table
        className={styles.table}
        role="grid"
        aria-multiselectable="true"
        aria-label="Media"
        onKeyDown={onKeyDown}
      >
        <colgroup>
          <col className={styles.colCheck} />
          <col className={styles.colThumb} />
          <col />
          <col className={styles.colKind} />
          <col className={styles.colDimensions} />
          <col className={styles.colSize} />
          <col className={styles.colCreated} />
          <col className={styles.colUsage} />
          <col className={styles.colDelete} />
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
            <SortHeader
              column="name"
              label="Name"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortHeader
              column="kind"
              label="Kind"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortHeader
              column="dimensions"
              label="Dimensions"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortHeader
              column="size"
              label="Size"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortHeader
              column="created"
              label="Created"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortHeader
              column="usage"
              label="Usage"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <th scope="col" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const selectedRow = selectedSet.has(item.media_id);
            const focused = focusedId === item.media_id;
            return (
              <tr
                key={item.media_id}
                data-testid={`media-row-${item.media_id}`}
                aria-selected={selectedRow}
                tabIndex={focused ? 0 : -1}
                className={selectedRow ? styles.rowSelected : undefined}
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
                <td className={styles.kindCell}>
                  <MediaKindIcon kind={item.kind} size={14} />
                  {mediaKindLabel(item.kind)}
                </td>
                <td className={styles.dimensionsCell}>
                  {item.kind === "image"
                    ? formatMediaDimensions(item.width, item.height)
                    : formatMediaDuration(null)}
                </td>
                <td className={styles.sizeCell}>
                  {formatMediaBytes(item.byte_size)}
                </td>
                <td
                  className={styles.createdCell}
                  title={formatMediaDateTime(item.created_at)}
                >
                  {formatMediaDate(item.created_at)}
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
                  <button
                    type="button"
                    className={styles.deleteButton}
                    data-testid={`media-delete-${item.media_id}`}
                    disabled={item.usage_count > 0 || busy}
                    title={
                      item.usage_count > 0
                        ? "Used by saved notes; remove those references first."
                        : "Delete this media"
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(item);
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
