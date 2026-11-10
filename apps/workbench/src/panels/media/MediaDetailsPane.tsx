import type { MediaDetailOut } from "@fsrs-cards/api-client";

import { MediaImage } from "../../media/MediaImage";
import { MediaKindIcon } from "../../media/MediaKindIcon";
import {
  formatMediaBytes,
  formatMediaDate,
  formatMediaDateTime,
  formatMediaDimensions,
  formatMediaDuration,
  mediaKindLabel,
  mediaUsageLabel,
  type MediaSelectionSummary,
} from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export interface MediaDetailsPaneProps {
  detail: MediaDetailOut | null;
  selection: MediaSelectionSummary | null;
  loading: boolean;
  error: string | null;
  onRetry(): void;
  onClose(): void;
  onOpenNote(noteId: string): void;
  onCopyReference(mediaId: string): void;
  onDelete(): void;
}

export function MediaDetailsPane({
  detail,
  selection,
  loading,
  error,
  onRetry,
  onClose,
  onOpenNote,
  onCopyReference,
  onDelete,
}: MediaDetailsPaneProps) {
  const multi = selection !== null && selection.selected > 1;

  return (
    <aside className={styles.details} aria-label="Media details">
      <header className={styles.detailsHeader}>
        <h3 className={styles.detailsTitle}>Details</h3>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Close details"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      {multi ? (
        <div className={styles.detailsBody}>
          <p className={styles.detailsSummary}>
            {selection.selected} selected · {formatMediaBytes(selection.bytes)}
          </p>
          <p className={styles.detailsMeta}>
            {selection.deletable.length} unused · {selection.blocked.length} in
            use
          </p>
          <button
            type="button"
            className={styles.button}
            onClick={onDelete}
            disabled={selection.deletable.length === 0}
          >
            Delete selected unused
          </button>
        </div>
      ) : loading ? (
        <p className={styles.notice}>Loading details…</p>
      ) : error !== null ? (
        <div className={styles.detailsBody}>
          <p className={styles.error} role="alert">
            {error}
          </p>
          <button type="button" className={styles.button} onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : detail === null ? (
        <p className={styles.notice}>
          Select a media item to see its details and the notes that use it.
        </p>
      ) : (
        <div className={styles.detailsBody}>
          <div className={styles.detailsPreview}>
            {detail.kind === "image" ? (
              <MediaImage
                mediaId={detail.media_id}
                alt={detail.original_name}
                className={styles.detailsImage}
              />
            ) : (
              <MediaKindIcon kind={detail.kind} size={48} />
            )}
          </div>
          <h4 className={styles.detailsName} title={detail.original_name}>
            {detail.original_name}
          </h4>
          <dl className={styles.metadata}>
            <dt>Kind</dt>
            <dd>{mediaKindLabel(detail.kind)}</dd>
            <dt>Type</dt>
            <dd>{detail.mime_type}</dd>
            <dt>{detail.kind === "image" ? "Dimensions" : "Duration"}</dt>
            <dd>
              {detail.kind === "image"
                ? formatMediaDimensions(detail.width, detail.height)
                : formatMediaDuration(null) || "—"}
            </dd>
            <dt>Size</dt>
            <dd>{formatMediaBytes(detail.byte_size)}</dd>
            <dt>Created</dt>
            <dd title={formatMediaDateTime(detail.created_at)}>
              {formatMediaDate(detail.created_at)}
            </dd>
            <dt>Usage</dt>
            <dd>{mediaUsageLabel(detail.usage_count)}</dd>
          </dl>

          <div className={styles.detailsActions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => onCopyReference(detail.media_id)}
            >
              Copy reference
            </button>
            <button
              type="button"
              className={styles.deleteButton}
              onClick={onDelete}
              disabled={detail.usage_count > 0}
              title={
                detail.usage_count > 0
                  ? "Remove the references from the notes below first."
                  : "Delete this media"
              }
            >
              Delete
            </button>
          </div>

          <h4 className={styles.usedByTitle}>Used by</h4>
          {detail.used_by.length === 0 ? (
            <p className={styles.notice}>No notes use this media.</p>
          ) : (
            <ul className={styles.usedByList}>
              {detail.used_by.map((reference) => (
                <li key={reference.note_id} className={styles.usedByItem}>
                  <div className={styles.usedByText}>
                    <span className={styles.usedByNote} title={reference.title}>
                      {reference.title}
                    </span>
                    <span className={styles.usedByDeck}>
                      {reference.deck_path}
                    </span>
                    <span className={styles.usedByDate}>
                      {formatMediaDate(reference.updated_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => onOpenNote(reference.note_id)}
                  >
                    Open note
                  </button>
                </li>
              ))}
            </ul>
          )}
          {detail.used_by_truncated ? (
            <p className={styles.detailsMeta}>
              Showing the first {detail.used_by.length} of{" "}
              {detail.usage_count} notes.
            </p>
          ) : null}
        </div>
      )}
    </aside>
  );
}
