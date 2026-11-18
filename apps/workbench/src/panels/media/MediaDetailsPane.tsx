import type { MediaDetailOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { MediaEmbed } from "../../media/MediaEmbed";
import { MediaKindIcon } from "../../media/MediaKindIcon";
import type { MediaStatus } from "./mediaBinModel";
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
  status: MediaStatus;
  loading: boolean;
  error: string | null;
  onRetry(): void;
  onClose(): void;
  onRename(): void;
  onEditTags(): void;
  onEditDescription(): void;
  onOpenNote(noteId: string): void;
  onOpenImage(mediaId: string, label: string): void;
  onCopyReference(mediaId: string): void;
  onDelete(): void;
  onRestore(): void;
  onPurge(): void;
}

type DetailsTab = "info" | "tags" | "usedBy";

export function MediaDetailsPane({
  detail,
  selection,
  status,
  loading,
  error,
  onRetry,
  onClose,
  onRename,
  onEditTags,
  onEditDescription,
  onOpenNote,
  onOpenImage,
  onCopyReference,
  onDelete,
  onRestore,
  onPurge,
}: MediaDetailsPaneProps) {
  const multi = selection !== null && selection.selected > 1;
  const recycled = status === "recycled";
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
            {recycled
              ? `${selection.blocked.length} still used by a note`
              : `${selection.deletable.length} unused · ${selection.blocked.length} in use`}
          </p>
          <div className={styles.detailsActions}>
            {recycled ? (
              <>
                <button
                  type="button"
                  className={styles.button}
                  onClick={onRestore}
                >
                  Restore selected
                </button>
                <button
                  type="button"
                  className={styles.deleteButton}
                  onClick={onPurge}
                  disabled={selection.deletable.length === 0}
                  title={
                    selection.deletable.length === 0
                      ? "Every selected media item is still used by a note."
                      : "Permanently delete the selected unused media items."
                  }
                >
                  Delete permanently…
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.button}
                  onClick={onEditTags}
                >
                  Edit tags…
                </button>
                <button
                  type="button"
                  className={styles.button}
                  onClick={onDelete}
                  disabled={selection.deletable.length === 0}
                >
                  Move unused to Recycle Bin
                </button>
              </>
            )}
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
                  <button
                    type="button"
                    className={styles.detailsImageButton}
                    onClick={() =>
                      onOpenImage(detail.media_id, detail.original_name)
                    }
                    aria-label={`Open ${detail.original_name} in the image viewer`}
                  >
                    <MediaEmbed
                      mediaId={detail.media_id}
                      alt={detail.original_name}
                      className={styles.detailsImage}
                    />
                  </button>
                ) : detail.kind === "video" || detail.kind === "audio" ? (
                  <MediaEmbed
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
                <dt>Dimensions</dt>
                <dd>{formatMediaDimensions(detail.width, detail.height) || "—"}</dd>
                <dt>Duration</dt>
                <dd>{formatMediaDuration(detail.duration_ms) || "—"}</dd>
                <dt>Size</dt>
                <dd>{formatMediaBytes(detail.byte_size)}</dd>
                <dt>Created</dt>
                <dd title={formatMediaDateTime(detail.created_at)}>
                  {formatMediaDate(detail.created_at)}
                </dd>
                {recycled ? (
                  <>
                    <dt>Deleted</dt>
                    <dd
                      title={
                        detail.deleted_at === null
                          ? ""
                          : formatMediaDateTime(detail.deleted_at)
                      }
                    >
                      {detail.deleted_at === null
                        ? "—"
                        : formatMediaDate(detail.deleted_at)}
                    </dd>
                  </>
                ) : null}
                <dt>Usage</dt>
                <dd>{mediaUsageLabel(detail.usage_count)}</dd>
                <dt>Tags</dt>
                <dd>{(detail.tags ?? []).length === 0 ? "—" : (detail.tags ?? []).join(", ")}</dd>
                <dt>Description</dt>
                <dd>{detail.description ? detail.description : "—"}</dd>
              </dl>
              <div className={styles.detailsActions}>
                {!recycled ? (
                  <>
                    <button
                      type="button"
                      className={styles.button}
                      onClick={onRename}
                    >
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
                      onClick={onEditDescription}
                    >
                      Edit description
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => onCopyReference(detail.media_id)}
                >
                  Copy reference
                </button>
              </div>
              {recycled ? (
                <div className={styles.detailsActions}>
                  <button
                    type="button"
                    className={styles.button}
                    onClick={onRestore}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className={styles.deleteButton}
                    onClick={onPurge}
                    disabled={detail.usage_count > 0}
                    title={
                      detail.usage_count > 0
                        ? "A note still uses this media item. Restore it or remove the reference first."
                        : "Delete this media item permanently"
                    }
                  >
                    Delete permanently…
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.deleteButton}
                  onClick={onDelete}
                  disabled={detail.usage_count > 0}
                  title={
                    detail.usage_count > 0
                      ? "Remove the references from the notes below first."
                      : "Move this media item to the Recycle Bin"
                  }
                >
                  Move to Recycle Bin…
                </button>
              )}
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
                {recycled
                  ? "Tags are kept with the media item and become editable again after you restore it."
                  : "Tags are shared labels across the library. Rename or delete a tag from the tag selector's right-click menu or Manage tags."}
              </p>
              {!recycled ? (
                <button
                  type="button"
                  className={styles.button}
                  onClick={onEditTags}
                >
                  Edit tags…
                </button>
              ) : null}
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
