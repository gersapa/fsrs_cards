import type { FsrsCardsClient, MediaTagCountOut } from "@fsrs-cards/api-client";
import { useState } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import { MediaConfirmDialog } from "./MediaConfirmDialog";
import { tagMatches } from "./mediaTags";
import styles from "./MediaPanel.module.css";

export interface MediaTagManageDialogProps {
  client: FsrsCardsClient;
  tags: readonly MediaTagCountOut[];
  initialTag?: string;
  container?: Element | null;
  onClose(): void;
  onChanged(): void;
}

export function MediaTagManageDialog({
  client,
  tags,
  initialTag,
  container,
  onClose,
  onChanged,
}: MediaTagManageDialogProps) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(
    initialTag ?? null,
  );
  const [newName, setNewName] = useState(initialTag ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<
    "rename" | "delete" | null
  >(null);
  const visible = tags.filter((item) => tagMatches(item.tag, filter));

  function choose(tag: string) {
    setSelected(tag);
    setNewName(tag);
    setError(null);
  }

  function requestRename() {
    if (selected === null) {
      return;
    }
    const target = newName.trim().toLocaleLowerCase();
    if (!target) {
      setError("Enter the new tag name.");
      return;
    }
    if (target === selected) {
      return;
    }
    if (tags.some((item) => item.tag === target)) {
      setPendingConfirm("rename");
      return;
    }
    void performRename(target);
  }

  async function performRename(target: string) {
    if (selected === null) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.renameMediaTag({ from: selected, to: target });
      setPendingConfirm(null);
      setSelected(null);
      setNewName("");
      onChanged();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not rename the tag.",
      );
    } finally {
      setBusy(false);
    }
  }

  function requestRemove() {
    if (selected !== null) {
      setPendingConfirm("delete");
    }
  }

  async function performRemove() {
    if (selected === null) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteMediaTag({ tag: selected });
      setPendingConfirm(null);
      setSelected(null);
      setNewName("");
      onChanged();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not delete the tag.",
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
        aria-label="Manage media tags"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className={styles.dialogHeader}>
          <h2>Manage tags</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close tag manager"
            onClick={onClose}
            disabled={busy}
          >
            ×
          </button>
        </header>
        <div className={styles.dialogBody}>
          <input
            className={styles.dialogInput}
            type="search"
            aria-label="Filter tags to manage"
            placeholder="Filter tags"
            autoFocus
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {visible.length === 0 ? (
            <p className={styles.dialogHint}>No tags match.</p>
          ) : (
            <div className={styles.manageTagList} role="listbox">
              {visible.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  role="option"
                  aria-selected={selected === item.tag}
                  className={
                    selected === item.tag
                      ? `${styles.manageTagRow} ${styles.tagRowSelected}`
                      : styles.manageTagRow
                  }
                  onClick={() => choose(item.tag)}
                >
                  <span>{item.tag}</span>
                  <span>{item.count}</span>
                </button>
              ))}
            </div>
          )}
          {selected !== null ? (
            <>
              <label className={styles.dialogLabel}>
                Rename “{selected}” to
                <input
                  className={styles.dialogInput}
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </label>
              <div className={styles.dialogActions}>
                <button
                  type="button"
                  className={styles.deleteButton}
                  onClick={requestRemove}
                  disabled={busy}
                >
                  Delete tag
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  onClick={requestRename}
                  disabled={busy || newName.trim() === ""}
                >
                  {busy ? "Saving…" : "Rename / merge"}
                </button>
              </div>
            </>
          ) : null}
          {error !== null ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <footer className={styles.dialogActions}>
            <button type="button" className={styles.button} onClick={onClose}>
              Close
            </button>
          </footer>
        </div>
      </div>
      {pendingConfirm !== null ? (
        <MediaConfirmDialog
          confirmation={
            pendingConfirm === "delete"
              ? {
                  title: `Delete the tag “${selected}”?`,
                  message:
                    "The tag is removed from every media item that uses it. The items stay in the library or Recycle Bin.",
                  confirmLabel: "Delete tag",
                }
              : {
                  title: "Merge the tags?",
                  message: `“${newName
                    .trim()
                    .toLocaleLowerCase()}” already exists. Renaming “${selected}” into it merges both tag sets.`,
                  confirmLabel: "Rename and merge",
                }
          }
          busy={busy}
          danger={pendingConfirm === "delete"}
          testIdPrefix={`media-tag-${pendingConfirm}`}
          container={container}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() =>
            pendingConfirm === "delete"
              ? void performRemove()
              : void performRename(newName.trim().toLocaleLowerCase())
          }
        />
      ) : null}
    </div>,
    portalTargetOf(container),
  );
}
