import type {
  FsrsCardsClient,
  MediaDetailOut,
  MediaListItemOut,
} from "@fsrs-cards/api-client";
import { useState } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import styles from "./MediaPanel.module.css";

export interface MediaDescriptionDialogProps {
  client: FsrsCardsClient;
  item: MediaListItemOut;
  detail: MediaDetailOut | null;
  container?: Element | null;
  onClose(): void;
  onSaved(detail: MediaDetailOut): void;
}

export function MediaDescriptionDialog({
  client,
  item,
  detail,
  container,
  onClose,
  onSaved,
}: MediaDescriptionDialogProps) {
  const initial =
    detail?.media_id === item.media_id ? (detail.description ?? "") : "";
  const [description, setDescription] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(clear: boolean) {
    const value = description.trim();
    if (!clear && value.length > 2000) {
      setError("Use 2000 characters or fewer.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateMedia(item.media_id, {
        description: clear || value === "" ? null : value,
      });
      onSaved(updated);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the description.",
      );
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className={styles.dialogBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Edit media description"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className={styles.dialogHeader}>
          <h2>Edit description</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close description dialog"
            onClick={onClose}
            disabled={busy}
          >
            ×
          </button>
        </header>
        <form
          className={styles.dialogBody}
          onSubmit={(event) => {
            event.preventDefault();
            void save(false);
          }}
        >
          <label className={styles.dialogLabel}>
            Description
            <textarea
              className={styles.dialogInput}
              maxLength={2000}
              rows={5}
              autoFocus
              value={description}
              placeholder="What is this image, audio, or video about?"
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <p className={styles.dialogHint}>
            The description travels with the media in a full collection (.fsz)
            archive. It is not the note's alt text.
          </p>
          {error !== null ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <footer className={styles.dialogActions}>
            <button
              type="button"
              className={styles.button}
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            {initial !== "" ? (
              <button
                type="button"
                className={styles.button}
                disabled={busy}
                onClick={() => void save(true)}
              >
                Clear
              </button>
            ) : null}
            <button
              type="submit"
              className={styles.primary}
              disabled={busy}
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </footer>
        </form>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
