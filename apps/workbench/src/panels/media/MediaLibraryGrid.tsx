import type { MediaListItemOut } from "@fsrs-cards/api-client";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { MediaKindIcon } from "../../media/MediaKindIcon";
import { MediaThumbnail } from "../../media/MediaThumbnail";
import type { MediaStatus } from "./mediaBinModel";
import {
  formatMediaBytes,
  formatMediaDimensions,
  formatMediaDuration,
  mediaUsageLabel,
} from "./mediaManagerModel";
import { visibleTags } from "./mediaTags";
import styles from "./MediaPanel.module.css";

export interface MediaLibraryGridProps {
  items: readonly MediaListItemOut[];
  selected: readonly string[];
  focusedId: string | null;
  status: MediaStatus;
  busy: boolean;
  thumbnailSize: number;
  onToggle(id: string): void;
  onItemClick(id: string, event: MouseEvent): void;
  onItemDoubleClick(id: string): void;
  onContextMenu(item: MediaListItemOut, event: MouseEvent): void;
  onHover(item: MediaListItemOut, event: MouseEvent): void;
  onLeave(): void;
  onDelete(item: MediaListItemOut): void;
  onRestore(item: MediaListItemOut): void;
  onDragStart(item: MediaListItemOut, event: DragEvent): void;
  onThumbnailZoom(delta: 1 | -1): void;
  onKeyDown(event: KeyboardEvent, columns: number): void;
}

export function MediaLibraryGrid({
  items,
  selected,
  focusedId,
  status,
  busy,
  thumbnailSize,
  onToggle,
  onItemClick,
  onItemDoubleClick,
  onContextMenu,
  onHover,
  onLeave,
  onDelete,
  onRestore,
  onDragStart,
  onThumbnailZoom,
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

  useEffect(() => {
    const element = gridRef.current;
    if (element === null) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }
      event.preventDefault();
      onThumbnailZoom(event.deltaY < 0 ? 1 : -1);
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [onThumbnailZoom]);

  return (
    <div
      ref={gridRef}
      className={styles.grid}
      style={
        { "--media-thumb-size": `${thumbnailSize}px` } as CSSProperties
      }
      role="listbox"
      aria-label="Media thumbnails"
      aria-multiselectable="true"
      onKeyDown={(event) => onKeyDown(event, columns)}
    >
      {items.map((item) => {
        const selectedItem = selectedSet.has(item.media_id);
        const focused = focusedId === item.media_id;
        const tags = visibleTags(item.tags ?? []);
        return (
          <div
            key={item.media_id}
            role="option"
            aria-selected={selectedItem}
            tabIndex={focused ? 0 : -1}
            className={selectedItem ? styles.tileSelected : styles.tile}
            data-testid={`media-tile-${item.media_id}`}
            draggable={status === "active"}
            onDragStart={(event) => {
              if (status === "active") {
                onDragStart(item, event);
              }
            }}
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
                maxEdge={thumbnailSize}
              />
              <span
                className={
                  status === "recycled"
                    ? styles.tileUsageRecycled
                    : item.usage_count > 0
                      ? styles.tileUsageUsed
                      : styles.tileUsageUnused
                }
              >
                {status === "recycled"
                  ? "In Recycle Bin"
                  : mediaUsageLabel(item.usage_count)}
              </span>
              {status === "recycled" ? (
                <button
                  type="button"
                  className={styles.tileRestore}
                  data-testid={`media-restore-${item.media_id}`}
                  aria-label={`Restore ${item.original_name}`}
                  title="Restore this media item to the library"
                  disabled={busy}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRestore(item);
                  }}
                >
                  ↺
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.tileDelete}
                  data-testid={`media-delete-${item.media_id}`}
                  aria-label={`Delete ${item.original_name}`}
                  title={
                    item.usage_count > 0
                      ? "Used by saved notes; remove those references first."
                      : "Move this media item to the Recycle Bin"
                  }
                  disabled={item.usage_count > 0 || busy}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(item);
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <div className={styles.tileName} title={item.original_name}>
              {item.original_name}
            </div>
            <div className={styles.tileMeta}>
              <MediaKindIcon kind={item.kind} size={12} />
              {item.kind === "image"
                ? formatMediaDimensions(item.width, item.height)
                : formatMediaDuration(item.duration_ms)}
              <span>{formatMediaBytes(item.byte_size)}</span>
            </div>
            {(item.tags ?? []).length > 0 ? (
              <div className={styles.tileTags} title={(item.tags ?? []).join(", ")}>
                {tags.shown.map((tag) => (
                  <span key={tag} className={styles.tagChip}>
                    {tag}
                  </span>
                ))}
                {tags.extra > 0 ? (
                  <span className={styles.tagChip}>+{tags.extra}</span>
                ) : null}
              </div>
            ) : null}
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
