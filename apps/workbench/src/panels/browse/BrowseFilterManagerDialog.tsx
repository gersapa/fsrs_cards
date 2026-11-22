import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { HelpButton } from "../../shell/HelpButton";
import { ownerDocumentOf, portalTargetOf } from "../../shell/portalTarget";
import { describeRsd, type RsdCondition } from "../../shell/rsd";
import type { SavedSearch } from "../../shell/savedSearches";
import { useEscapeToClose } from "../../shell/useEscapeToClose";
import {
  findFilterFragment,
  removeFilterFragment,
} from "./elementFilter";
import styles from "./BrowseFilterManagerDialog.module.css";

function isFilterOnly(search: SavedSearch): boolean {
  if (search.semantic) {
    return false;
  }
  if (search.query.trim() === "") {
    return true;
  }
  const match = findFilterFragment(search.query);
  return (
    match !== null &&
    removeFilterFragment(search.query, match).trim() === ""
  );
}

export interface BrowseFilterManagerDialogProps {
  container: HTMLElement | null;
  searches: SavedSearch[];
  currentFilterFragment: string;
  /** The RSD condition in the draft filter rows, or null. */
  currentFilterRsd: RsdCondition | null;
  onLoad(search: SavedSearch): void;
  onSaveFilter(name: string): string | null;
  onRename(oldName: string, newName: string): string | null;
  onDelete(name: string): void;
  onClose(): void;
}

export function BrowseFilterManagerDialog({
  container,
  searches,
  currentFilterFragment,
  currentFilterRsd,
  onLoad,
  onSaveFilter,
  onRename,
  onDelete,
  onClose,
}: BrowseFilterManagerDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [saveName, setSaveName] = useState("");
  const [renaming, setRenaming] = useState<{
    name: string;
    value: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const hasDraft =
    currentFilterFragment.trim() !== "" || currentFilterRsd !== null;

  useEscapeToClose(true, onClose, container, dialogRef);

  useEffect(() => {
    const doc = ownerDocumentOf(container ?? null);
    previousFocusRef.current = doc.activeElement as HTMLElement | null;
    const target =
      dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]") ??
      dialogRef.current;
    target?.focus({ preventScroll: true });
    return () => {
      const previous = previousFocusRef.current;
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [container]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Tab") {
        return;
      }
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = ownerDocumentOf(container ?? null).activeElement;
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last?.focus();
      }
    },
    [container],
  );

  function saveFilter(): void {
    const name = saveName.trim();
    if (name === "") {
      setError("Enter a name.");
      return;
    }
    const nextError = onSaveFilter(name);
    if (nextError !== null) {
      setError(nextError);
      return;
    }
    setError(null);
    setSaveName("");
  }

  function commitRename(): void {
    if (renaming === null) {
      return;
    }
    const name = renaming.value.trim();
    if (name === "") {
      setError("Enter a name.");
      return;
    }
    const nextError = onRename(renaming.name, name);
    if (nextError !== null) {
      setError(nextError);
      return;
    }
    setError(null);
    setRenaming(null);
  }

  return createPortal(
    <div
      className={styles.backdrop}
      data-testid="browse-filter-manager"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Saved filters
          </h2>
          <div className={styles.headerActions}>
            <HelpButton
              topic="browse"
              subject="Saved filters"
              hint="Saved filters reuse the Browser's saved searches. Load one to replace the whole search, or save only the current filter rows."
            />
            <button
              type="button"
              className={styles.close}
              aria-label="Close saved filters"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <div className={styles.list}>
          {searches.length === 0 ? (
            <p className={styles.empty}>No saved entries yet.</p>
          ) : (
            searches.map((search) => (
              <div
                key={search.name}
                className={styles.savedRow}
                data-testid="browse-filter-saved-row"
              >
                <div className={styles.savedMain}>
                  {renaming?.name === search.name ? (
                    <div className={styles.renameRow}>
                      <input
                        className={styles.input}
                        value={renaming.value}
                        data-autofocus
                        autoFocus
                        data-testid="browse-filter-rename-input"
                        onChange={(event) =>
                          setRenaming({
                            name: search.name,
                            value: event.target.value,
                          })
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRename();
                          } else if (event.key === "Escape") {
                            setRenaming(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={commitRename}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={() => setRenaming(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className={styles.nameRow}>
                      <span className={styles.name}>{search.name}</span>
                      <span
                        className={`${styles.badge} ${
                          isFilterOnly(search) ? styles.filterBadge : ""
                        }`}
                      >
                        {isFilterOnly(search) ? "Filter" : "Search"}
                      </span>
                    </div>
                  )}
                  <code className={styles.query}>
                    {search.query === "" ? "(all cards)" : search.query}
                  </code>
                  {search.semantic ? (
                    <span className={styles.semantic}>
                      meaning: {search.semantic}
                    </span>
                  ) : null}
                  {search.rsd ? (
                    <span className={styles.semantic}>
                      {describeRsd(search.rsd)}
                    </span>
                  ) : null}
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.smallButton}
                    data-autofocus
                    onClick={() => {
                      onLoad(search);
                      onClose();
                    }}
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    className={styles.smallButton}
                    onClick={() => {
                      setRenaming({ name: search.name, value: search.name });
                      setError(null);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className={styles.smallButton}
                    onClick={() => {
                      onDelete(search.name);
                      if (renaming?.name === search.name) {
                        setRenaming(null);
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.footer}>
          <label className={styles.saveLabel}>
            <span>Save current filter</span>
            <input
              className={styles.input}
              value={saveName}
              placeholder="Name"
              data-testid="browse-filter-save-name"
              disabled={!hasDraft}
              onChange={(event) => {
                setSaveName(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  saveFilter();
                }
              }}
            />
          </label>
          <button
            type="button"
            className={styles.smallButton}
            data-testid="browse-filter-save"
            disabled={!hasDraft || saveName.trim() === ""}
            onClick={saveFilter}
          >
            Save filter
          </button>
          <button type="button" className={styles.button} onClick={onClose}>
            Close
          </button>
        </div>
        {currentFilterRsd ? (
          <p className={styles.hint}>{describeRsd(currentFilterRsd)}</p>
        ) : null}
        <p className={styles.hint}>
          A saved filter stores only the filter rows. A saved search can also
          keep the text and meaning fields.
        </p>
      </div>
    </div>,
    portalTargetOf(container ?? null),
  );
}
