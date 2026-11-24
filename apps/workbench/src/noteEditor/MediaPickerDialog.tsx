import type {
  FsrsCardsClient,
  MediaKindFilter,
  MediaListItemOut,
} from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { MediaKindIcon } from "../media/MediaKindIcon";
import { MediaThumbnail } from "../media/MediaThumbnail";
import { portalTargetOf } from "../shell/portalTarget";
import styles from "./MediaPickerDialog.module.css";

const PAGE_SIZE = 24;

const KIND_OPTIONS: { value: MediaKindFilter; label: string }[] = [
  { value: "all", label: "All media" },
  { value: "image", label: "Images" },
  { value: "audio", label: "Audio" },
  { value: "video", label: "Video" },
];

export interface MediaPickerDialogProps {
  client: FsrsCardsClient;
  /** An element inside the owning window; keeps a detached pane's overlay. */
  container?: Element | null;
  /** The floating browser card window paints above the workbench layer. */
  elevated?: boolean;
  /** `link` wraps selected text; `insert` embeds the chosen item inline. */
  mode?: "link" | "insert";
  onPick: (item: MediaListItemOut) => void;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A focused view of the media library used to link selected field text or to
 * insert an existing item inline. The library itself stays a normal panel; this
 * dialog only lists and picks.
 */
export function MediaPickerDialog({
  client,
  container,
  elevated = false,
  mode = "link",
  onPick,
  onClose,
}: MediaPickerDialogProps) {
  const linkMode = mode === "link";
  const dialogLabel = linkMode ? "Link to media" : "Insert media from library";
  const [kind, setKind] = useState<MediaKindFilter>("all");
  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<MediaListItemOut[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<MediaListItemOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = query.trim();
      if (next !== committedQuery) {
        setCommittedQuery(next);
        setOffset(0);
        setSelected(null);
      }
    }, 200);
    return () => window.clearTimeout(handle);
  }, [committedQuery, query]);

  useEffect(() => {
    const current = ++generation.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setLoading(true);
    setError(null);
    client
      .listMedia(
        {
          kind,
          q: committedQuery,
          sort: "created",
          direction: "desc",
          limit: PAGE_SIZE,
          offset,
        },
        { signal: controller.signal },
      )
      .then((result) => {
        if (current !== generation.current) {
          return;
        }
        setItems(result.items);
        setTotal(result.total);
        setSelected((choice) =>
          choice !== null &&
          result.items.some((item) => item.media_id === choice.media_id)
            ? choice
            : null,
        );
      })
      .catch((caught: unknown) => {
        if (
          current !== generation.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }
        setError(
          caught instanceof Error ? caught.message : "Could not load media.",
        );
      })
      .finally(() => {
        if (current === generation.current) {
          setLoading(false);
        }
      });
  }, [client, committedQuery, kind, offset, reload]);

  useEffect(() => () => abort.current?.abort(), []);

  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);
  const canPrevious = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  function choose(item: MediaListItemOut) {
    setSelected(item);
  }

  function confirmPick() {
    if (selected !== null) {
      onPick(selected);
    }
  }

  return createPortal(
    <div
      className={`${styles.backdrop}${elevated ? ` ${styles.elevated}` : ""}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className={styles.header}>
          <h2>{dialogLabel}</h2>
          <button
            className={styles.close}
            type="button"
            aria-label="Close media picker"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className={styles.filters}>
          <input
            className={styles.search}
            aria-label="Search media"
            placeholder="Search media…"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className={styles.kindFilter}
            aria-label="Media kind"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as MediaKindFilter);
              setOffset(0);
              setSelected(null);
            }}
          >
            {KIND_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {error !== null ? (
          <div className={styles.notice} role="alert">
            <span>{error}</span>
            <button
              className={styles.button}
              type="button"
              onClick={() => setReload((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        ) : loading && items.length === 0 ? (
          <p className={styles.notice}>Loading media…</p>
        ) : items.length === 0 ? (
          <p className={styles.notice}>
            {committedQuery
              ? "No media match this search."
              : linkMode
                ? "No media yet. Upload one with Insert media first."
                : "No media yet. Upload one from the editor toolbar."}
          </p>
        ) : (
          <div
            className={styles.grid}
            role="listbox"
            aria-label="Media"
            data-testid="media-picker-grid"
          >
            {items.map((item) => {
              const active = selected?.media_id === item.media_id;
              return (
                <button
                  key={item.media_id}
                  className={active ? styles.tileSelected : styles.tile}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-testid={`media-picker-item-${item.media_id}`}
                  title={item.original_name}
                  onClick={() => choose(item)}
                  onDoubleClick={() => onPick(item)}
                >
                  <span className={styles.thumb}>
                    <MediaThumbnail
                      mediaId={item.media_id}
                      kind={item.kind}
                      alt={item.original_name}
                      className={styles.thumbImage}
                    />
                  </span>
                  <span className={styles.name}>{item.original_name}</span>
                  <span className={styles.meta}>
                    <MediaKindIcon kind={item.kind} size={12} />
                    {formatSize(item.byte_size)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <footer className={styles.footer}>
          <span className={styles.summary}>
            {total === 0
              ? "No media"
              : `Showing ${start}–${end} of ${total}`}
            {selected !== null ? ` · ${selected.original_name}` : ""}
          </span>
          <span className={styles.pager}>
            <button
              className={styles.button}
              type="button"
              disabled={!canPrevious || loading}
              onClick={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}
            >
              Previous
            </button>
            <button
              className={styles.button}
              type="button"
              disabled={!canNext || loading}
              onClick={() => setOffset((value) => value + PAGE_SIZE)}
            >
              Next
            </button>
          </span>
          <button
            className={styles.button}
            type="button"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className={styles.primary}
            type="button"
            disabled={selected === null}
            onClick={confirmPick}
          >
            {linkMode ? "Link" : "Insert"}
          </button>
        </footer>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
