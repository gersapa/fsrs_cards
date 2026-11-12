import type {
  FsrsCardsClient,
  MediaDetailOut,
  MediaListItemOut,
} from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import { formatMediaDate } from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export interface MediaRenameDialogProps {
  client: FsrsCardsClient;
  item: MediaListItemOut;
  detail: MediaDetailOut | null;
  container?: Element | null;
  onOpenNote(noteId: string): void;
  onClose(): void;
  onRenamed(detail: MediaDetailOut): void;
}

function validateName(value: string): string | null {
  const name = value.trim();
  if (!name) {
    return "Enter a name.";
  }
  if (name.length > 255) {
    return "Use 255 characters or fewer.";
  }
  if (name.includes("/") || name.includes("\\")) {
    return "The name cannot contain path separators.";
  }
  if ([...name].some((character) => !/\S/.test(character) && character !== " ")) {
    return "The name cannot contain control characters.";
  }
  return null;
}

export function MediaRenameDialog({
  client,
  item,
  detail,
  container,
  onOpenNote,
  onClose,
  onRenamed,
}: MediaRenameDialogProps) {
  const [name, setName] = useState(item.original_name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [impact, setImpact] = useState<MediaDetailOut | null>(
    detail?.media_id === item.media_id ? detail : null,
  );
  const [impactLoading, setImpactLoading] = useState(false);

  useEffect(() => {
    if (
      impact !== null ||
      item.usage_count === 0 ||
      item.usage_count === undefined
    ) {
      return;
    }
    let cancelled = false;
    setImpactLoading(true);
    client
      .getMedia(item.media_id)
      .then((value) => {
        if (!cancelled) {
          setImpact(value);
        }
      })
      .catch(() => {
        // The count is still shown; the list is a convenience.
      })
      .finally(() => {
        if (!cancelled) {
          setImpactLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, impact, item.media_id, item.usage_count]);

  async function save() {
    const problem = validateName(name);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await client.updateMedia(item.media_id, {
        original_name: name.trim(),
      });
      onRenamed(updated);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not rename the image.",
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
        aria-label="Rename media"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className={styles.dialogHeader}>
          <h2>Rename image</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close rename dialog"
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
            void save();
          }}
        >
          <label className={styles.dialogLabel}>
            Name
            <input
              className={styles.dialogInput}
              maxLength={255}
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <p className={styles.dialogHint}>
            Renaming changes the display name only. Notes reference the image by
            ID, so links, the stored file, and backups keep working. Alt text
            already written into a note is unchanged.
          </p>

          <section className={styles.impactBlock} aria-label="Usage">
            <h3>
              Used by {impact?.usage_count ?? item.usage_count} note
              {(impact?.usage_count ?? item.usage_count) === 1 ? "" : "s"}
            </h3>
            {impactLoading ? (
              <p className={styles.dialogHint}>Loading used-by notes…</p>
            ) : impact !== null && impact.used_by.length > 0 ? (
              <ul className={styles.usedByList}>
                {impact.used_by.slice(0, 5).map((reference) => (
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
            ) : (
              <p className={styles.dialogHint}>No notes use this image.</p>
            )}
          </section>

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
            <button
              type="submit"
              className={styles.primary}
              disabled={busy || name.trim() === ""}
            >
              {busy ? "Renaming…" : "Rename"}
            </button>
          </footer>
        </form>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
