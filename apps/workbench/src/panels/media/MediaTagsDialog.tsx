import type {
  FsrsCardsClient,
  MediaListItemOut,
  MediaTagCountOut,
} from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import {
  getTagSuggestionPrefs,
  subscribeTagSuggestionPrefs,
} from "../../tagSuggestions/tagSuggestionPreferences";
import {
  filterMediaTagSuggestions,
  mediaSuggestionReasonLabel,
  parseTagInput,
  tagsInputValue,
} from "./mediaTags";
import { useMediaTagSuggestions } from "./useMediaTagSuggestions";
import styles from "./MediaPanel.module.css";

export interface MediaTagsDialogProps {
  client: FsrsCardsClient;
  items: readonly MediaListItemOut[];
  allTags: readonly MediaTagCountOut[];
  container?: Element | null;
  onClose(): void;
  onSaved(): void;
}

export function MediaTagsDialog({
  client,
  items,
  allTags,
  container,
  onClose,
  onSaved,
}: MediaTagsDialogProps) {
  const single = items.length === 1 ? items[0]! : null;
  const [tagsText, setTagsText] = useState(
    single === null ? "" : tagsInputValue(single.tags ?? []),
  );
  const [addText, setAddText] = useState("");
  const [removeText, setRemoveText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tagPrefs, setTagPrefs] = useState(getTagSuggestionPrefs);
  useEffect(
    () =>
      subscribeTagSuggestionPrefs(() =>
        setTagPrefs(getTagSuggestionPrefs()),
      ),
    [],
  );
  const suggestions = useMediaTagSuggestions(
    client,
    single?.media_id ?? null,
    {
      enabled: tagPrefs.mediaChips,
      limit: tagPrefs.mediaMaxSuggestions,
      semantic: tagPrefs.mediaSemantic,
      semanticMinScore: tagPrefs.mediaSemanticThreshold / 100,
      semanticLimit: tagPrefs.mediaSemanticLimit,
      noteLimit: tagPrefs.mediaNoteLimit,
    },
  );
  const visibleSuggestions = filterMediaTagSuggestions(
    suggestions.items,
    tagsText,
  );

  function appendSuggestion(tag: string) {
    if (single !== null) {
      const current = parseTagInput(tagsText);
      if (!current.includes(tag)) {
        setTagsText(tagsInputValue([...current, tag]));
      }
      return;
    }
    const current = parseTagInput(addText);
    if (!current.includes(tag)) {
      setAddText(tagsInputValue([...current, tag]));
    }
  }

  async function save() {
    setError(null);
    if (single !== null) {
      const tags = parseTagInput(tagsText);
      setBusy(true);
      try {
        await client.updateMedia(single.media_id, { tags });
        onSaved();
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Could not save tags.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    const add = parseTagInput(addText);
    const remove = parseTagInput(removeText);
    if (add.length === 0 && remove.length === 0) {
      setError("Enter at least one tag to add or remove.");
      return;
    }
    if (add.some((tag) => remove.includes(tag))) {
      setError("A tag cannot be both added and removed.");
      return;
    }
    setBusy(true);
    try {
      await client.bulkTagMedia({
        media_ids: items.map((item) => item.media_id),
        add,
        remove,
      });
      onSaved();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save tags.",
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
        aria-label="Edit media tags"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className={styles.dialogHeader}>
          <h2>Edit tags</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close tag dialog"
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
          <p className={styles.dialogHint}>
            {single !== null
              ? "Separate tags with commas. Saving replaces this item's tags."
              : `Applies to ${items.length} selected items. Use the two fields to add or remove tags; other tags stay.`}
          </p>
          {single !== null ? (
            <label className={styles.dialogLabel}>
              Tags
              <input
                className={styles.dialogInput}
                autoFocus
                value={tagsText}
                onChange={(event) => setTagsText(event.target.value)}
                placeholder="anatomy, heart"
              />
            </label>
          ) : (
            <>
              <label className={styles.dialogLabel}>
                Add tags
                <input
                  className={styles.dialogInput}
                  autoFocus
                  value={addText}
                  onChange={(event) => setAddText(event.target.value)}
                  placeholder="anatomy, heart"
                />
              </label>
              <label className={styles.dialogLabel}>
                Remove tags
                <input
                  className={styles.dialogInput}
                  value={removeText}
                  onChange={(event) => setRemoveText(event.target.value)}
                  placeholder="old tag"
                />
              </label>
            </>
          )}

          {single !== null && visibleSuggestions.length > 0 ? (
            <div
              className={styles.tagSuggestions}
              role="group"
              aria-label="Suggested tags"
              data-testid="media-tag-suggestions"
            >
              <span className={styles.tagSuggestionsLabel}>Suggested</span>
              {visibleSuggestions.map((suggestion) => (
                <button
                  key={suggestion.tag}
                  type="button"
                  className={styles.suggestedTagChip}
                  title={mediaSuggestionReasonLabel(suggestion)}
                  aria-label={`Add suggested tag ${suggestion.tag}`}
                  onClick={() => appendSuggestion(suggestion.tag)}
                >
                  + {suggestion.tag}
                </button>
              ))}
            </div>
          ) : null}

          {allTags.length > 0 ? (
            <div className={styles.tagSuggestions} aria-label="Existing tags">
              {allTags.slice(0, 40).map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  className={styles.tagChip}
                  onClick={() => appendSuggestion(item.tag)}
                >
                  + {item.tag}
                </button>
              ))}
            </div>
          ) : null}
          <p className={styles.dialogHint}>
            Tags are lowercase and case-insensitive. Up to 32 tags per item, 64
            characters each.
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
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? "Saving…" : "Save tags"}
            </button>
          </footer>
        </form>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
