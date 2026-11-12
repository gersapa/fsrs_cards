import type { MediaDetailOut } from "@fsrs-cards/api-client";
import { useState } from "react";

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
  onRename(): void;
  onEditTags(): void;
  onOpenNote(noteId: string): void;
  onCopyReference(mediaId: string): void;
  onDelete(): void;
}

type DetailsTab = "info" | "tags" | "usedBy";

export function MediaDetailsPane({
  detail,
  selection,
  loading,
  error,
  onRetry,
  onClose,
  onRename,
  onEditTags,
  onOpenNote,
  onCopyReference,
  onDelete,
}: MediaDetailsPaneProps) {
  const multi = selection !== null && selection.selected > 1;
  const [tab, setTab] = useState<DetailsTab>("info");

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

      {!multi && detail !== null ? (
        <div
          className={styles.detailsTabs}
          role="tablist"
          aria-label="Media details sections"
        >
          {(
            [
              ["info", "Info"],
              ["tags", "Tags"],
              ["usedBy", "Used by"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={styles.detailsTab}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {multi ? (
        <div className={styles.detailsBody}>
          <p className={styles.detailsSummary}>
            {selection.selected} selected · {formatMediaBytes(selection.bytes)}
          </p>
          <p className={styles.detailsMeta}>
            {selection.deletable.length} unused · {selection.blocked.length} in
            use
          </p>
          <div className={styles.detailsActions}>
            <button type="button" className={styles.button} onClick={onEditTags}>
              Edit tags…
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={onDelete}
              disabled={selection.deletable.length === 0}
            >
              Delete selected unused
            </button>
          </div>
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
          {tab === "info" ? (
            <>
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
                <dt>Tags</dt>
                <dd>{(detail.tags ?? []).length === 0 ? "—" : (detail.tags ?? []).join(", ")}</dd>
              </dl>
              <div className={styles.detailsActions}>
                <button type="button" className={styles.button} onClick={onRename}>
                  Rename
                </button>
                <button
                  type="button"
                  className={styles.button}
                  onClick={onEditTags}
                >
                  Edit tags
                </button>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => onCopyReference(detail.media_id)}
                >
                  Copy reference
                </button>
              </div>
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
            </>
          ) : tab === "tags" ? (
            <>
              <h4 className={styles.usedByTitle}>Tags</h4>
              {(detail.tags ?? []).length === 0 ? (
                <p className={styles.notice}>No tags yet.</p>
              ) : (
                <div className={styles.tagSuggestions}>
                  {(detail.tags ?? []).map((tag) => (
                    <span key={tag} className={styles.tagChip}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              <p className={styles.detailsMeta}>
                Tags are shared labels across the library. Rename or delete a
                tag from the tag selector's right-click menu or Manage tags.
              </p>
              <button type="button" className={styles.button} onClick={onEditTags}>
                Edit tags…
              </button>
            </>
          ) : (
            <>
              <h4 className={styles.usedByTitle}>Used by</h4>
              {detail.used_by.length === 0 ? (
                <p className={styles.notice}>No notes use this media.</p>
              ) : (
                <ul className={styles.usedByList}>
                  {detail.used_by.map((reference) => (
                    <li key={reference.note_id} className={styles.usedByItem}>
                      <div className={styles.usedByText}>
                        <span
                          className={styles.usedByNote}
                          title={reference.title}
                        >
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
            </>
          )}
        </div>
      )}
    </aside>
  );
}
