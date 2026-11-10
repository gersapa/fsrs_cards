import type { MediaListItemOut } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

import { MediaKindIcon } from "../../media/MediaKindIcon";
import { MediaThumbnail } from "../../media/MediaThumbnail";
import {
  formatMediaBytes,
  formatMediaDimensions,
  mediaUsageLabel,
} from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export interface MediaLibraryGridProps {
  items: readonly MediaListItemOut[];
  selected: readonly string[];
  focusedId: string | null;
  busy: boolean;
  onToggle(id: string): void;
  onItemClick(id: string, event: MouseEvent): void;
  onItemDoubleClick(id: string): void;
  onContextMenu(item: MediaListItemOut, event: MouseEvent): void;
  onHover(item: MediaListItemOut, event: MouseEvent): void;
  onLeave(): void;
  onDelete(item: MediaListItemOut): void;
  onKeyDown(event: KeyboardEvent, columns: number): void;
}

export function MediaLibraryGrid({
  items,
  selected,
  focusedId,
  busy,
  onToggle,
  onItemClick,
  onItemDoubleClick,
  onContextMenu,
  onHover,
  onLeave,
  onDelete,
  onKeyDown,
}: MediaLibraryGridProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(1);
  const selectedSet = new Set(selected);

  useEffect(() => {
    const element = gridRef.current;
    if (element === null) {
      return;
    }
    const update = () => {
      const computed = globalThis.getComputedStyle(element);
      setColumns(
        Math.max(1, computed.gridTemplateColumns.split(" ").filter(Boolean).length),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length]);

  return (
    <div
      ref={gridRef}
      className={styles.grid}
      role="listbox"
      aria-label="Media thumbnails"
      aria-multiselectable="true"
      onKeyDown={(event) => onKeyDown(event, columns)}
    >
      {items.map((item) => {
        const selectedItem = selectedSet.has(item.media_id);
        const focused = focusedId === item.media_id;
        return (
          <div
            key={item.media_id}
            role="option"
            aria-selected={selectedItem}
            tabIndex={focused ? 0 : -1}
            className={selectedItem ? styles.tileSelected : styles.tile}
            data-testid={`media-tile-${item.media_id}`}
            onClick={(event) => onItemClick(item.media_id, event)}
            onDoubleClick={() => onItemDoubleClick(item.media_id)}
            onContextMenu={(event) => onContextMenu(item, event)}
            onMouseEnter={(event) => onHover(item, event)}
            onMouseLeave={onLeave}
          >
            <div className={styles.tileFrame}>
              <MediaThumbnail
                mediaId={item.media_id}
                kind={item.kind}
                alt={item.original_name}
                className={styles.tileImage}
              />
              <span
                className={
                  item.usage_count > 0
                    ? styles.tileUsageUsed
                    : styles.tileUsageUnused
                }
              >
                {mediaUsageLabel(item.usage_count)}
              </span>
              <button
                type="button"
                className={styles.tileDelete}
                data-testid={`media-delete-${item.media_id}`}
                aria-label={`Delete ${item.original_name}`}
                title={
                  item.usage_count > 0
                    ? "Used by saved notes; remove those references first."
                    : "Delete this media"
                }
                disabled={item.usage_count > 0 || busy}
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(item);
                }}
              >
                ×
              </button>
            </div>
            <div className={styles.tileName} title={item.original_name}>
              {item.original_name}
            </div>
            <div className={styles.tileMeta}>
              <MediaKindIcon kind={item.kind} size={12} />
              {item.kind === "image"
                ? formatMediaDimensions(item.width, item.height)
                : ""}
              <span>{formatMediaBytes(item.byte_size)}</span>
            </div>
            <button
              type="button"
              className={styles.tileSelect}
              aria-label={
                selectedItem
                  ? `Deselect ${item.original_name}`
                  : `Select ${item.original_name}`
              }
              aria-pressed={selectedItem}
              onClick={(event) => {
                event.stopPropagation();
                onToggle(item.media_id);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
