import type { MediaListItemOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import { MediaImage } from "../../media/MediaImage";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { ownerWindowOf } from "../../shell/portalTarget";
import {
  deletableMediaIds,
  formatMediaBytes,
  mediaUsageLabel,
} from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export function MediaPanel() {
  const { client, events } = useServices();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const generation = useRef(0);
  const [items, setItems] = useState<MediaListItemOut[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const result = await client.listMedia();
      if (current !== generation.current) {
        return;
      }
      setItems(result.items);
      setTotalBytes(result.total_bytes);
    } catch (caught) {
      if (current !== generation.current) {
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "Could not load images.",
      );
    } finally {
      if (current === generation.current) {
        setLoading(false);
      }
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const unsubscribers = [
      events.on("media.changed", () => void load()),
      events.on("cards.changed", () => void load()),
      events.on("note.saved", () => void load()),
      events.on("note.deleted", () => void load()),
      events.on("library.changed", () => void load()),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
    };
  }, [events, load]);

  async function removeOne(item: MediaListItemOut) {
    const win = ownerWindowOf(panelRef.current);
    if (!win.confirm(`Delete "${item.original_name}"? This cannot be undone.`)) {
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
      events.emit("status.hint", {
        text:
          caught instanceof Error
            ? caught.message
            : "Could not delete the image.",
      });
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function removeUnused() {
    const ids = deletableMediaIds(items);
    if (ids.length === 0) {
      return;
    }
    const win = ownerWindowOf(panelRef.current);
    const label = ids.length === 1 ? "1 unused image" : `${ids.length} unused images`;
    if (!win.confirm(`Delete ${label}? This cannot be undone.`)) {
      return;
    }
    setBusy(true);
    const deleted: string[] = [];
    let failures = 0;
    try {
      for (const mediaId of ids) {
        try {
          await client.deleteMedia(mediaId);
          deleted.push(mediaId);
        } catch {
          failures += 1;
        }
      }
      if (deleted.length > 0) {
        events.emit("media.changed", { mediaIds: deleted, deleted: true });
      }
      if (failures > 0) {
        events.emit("status.hint", {
          text:
            failures === 1
              ? "One image could not be deleted."
              : `${failures} images could not be deleted.`,
        });
      }
      void load();
    } finally {
      setBusy(false);
    }
  }

  const unusedCount = deletableMediaIds(items).length;

  return (
    <div className={styles.root} ref={panelRef} data-testid="media-panel">
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>Media</h2>
          <HelpButton
            topic="media"
            subject="the media manager"
            hint="Images live in the library's media store. Only unused images can be deleted."
          />
        </div>
        <div className={styles.summary}>
          {items.length} image{items.length === 1 ? "" : "s"} ·{" "}
          {formatMediaBytes(totalBytes)}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            onClick={() => void load()}
            disabled={loading || busy}
          >
            Refresh
          </button>
          <button
            type="button"
            className={styles.button}
            data-testid="media-delete-unused"
            onClick={() => void removeUnused()}
            disabled={unusedCount === 0 || busy}
          >
            Delete unused ({unusedCount})
          </button>
        </div>
      </header>

      {error !== null ? (
        <div className={styles.error} role="alert">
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

      {loading && items.length === 0 ? (
        <p className={styles.notice}>Loading images…</p>
      ) : items.length === 0 ? (
        <p className={styles.notice} data-testid="media-empty">
          No images uploaded yet. Insert one from the note editor.
        </p>
      ) : (
        <div className={styles.list} role="list">
          {items.map((item) => (
            <div
              key={item.media_id}
              className={styles.row}
              role="listitem"
              data-testid={`media-row-${item.media_id}`}
            >
              <div className={styles.thumbCell}>
                <MediaImage
                  mediaId={item.media_id}
                  alt={item.original_name}
                  className={styles.thumbnail}
                  fallbackClassName={styles.thumbnailFallback}
                />
              </div>
              <div className={styles.nameCell}>
                <span className={styles.name} title={item.original_name}>
                  {item.original_name}
                </span>
                <span className={styles.meta}>
                  {item.width} × {item.height} · {formatMediaBytes(item.byte_size)}
                </span>
              </div>
              <span className={styles.usage}>
                {mediaUsageLabel(item.usage_count)}
              </span>
              <button
                type="button"
                className={styles.deleteButton}
                data-testid={`media-delete-${item.media_id}`}
                title={
                  item.usage_count > 0
                    ? "Used by saved notes; remove those references first."
                    : "Delete this image"
                }
                disabled={item.usage_count > 0 || busy}
                onClick={() => void removeOne(item)}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
