import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

import styles from "./NoteEditor.module.css";
import { AnchoredPopover } from "../shell/AnchoredPopover";

function enabledItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (!container) {
    return [];
  }
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    ),
  );
}

/**
 * The footer `⋮` menu: the card actions that make sense while editing a note.
 *
 * Bury, suspend, reset, and delete take effect immediately; reset and delete
 * ask for a second click on the same entry. The menu is single-card, so every
 * action targets the card currently shown in the editor.
 */
export function CardActionsMenu({
  open,
  triggerRef,
  busy,
  cardId,
  noteGuid,
  suspended,
  buried,
  disabledReason,
  onToggle,
  onClose,
  onBury,
  onUnbury,
  onSuspend,
  onUnsuspend,
  onReset,
  onCardInfo,
  onReviewHistory,
  onCopyNoteGuid,
  onCopyCardId,
  onDeleteNote,
}: {
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  busy: boolean;
  cardId: string | null;
  noteGuid: string | null;
  suspended: boolean;
  buried: boolean;
  disabledReason?: string;
  onToggle: () => void;
  onClose: () => void;
  onBury: () => void;
  onUnbury: () => void;
  onSuspend: () => void;
  onUnsuspend: () => void;
  onReset: () => void;
  onCardInfo: () => void;
  onReviewHistory: () => void;
  onCopyNoteGuid: () => void;
  onCopyCardId: () => void;
  onDeleteNote: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Focus the first entry before paint so the menu is immediately keyboard
  // operable; the portal is in place by the time this layout effect runs.
  useLayoutEffect(() => {
    if (!open) {
      setConfirmReset(false);
      setConfirmDelete(false);
      return;
    }
    enabledItems(menuRef.current)[0]?.focus({ preventScroll: true });
  }, [open]);

  function run(action: () => void) {
    onClose();
    action();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const items = enabledItems(menuRef.current);
    if (items.length === 0) {
      return;
    }
    event.preventDefault();
    const current = items.indexOf(
      event.currentTarget.ownerDocument.activeElement as HTMLButtonElement,
    );
    let next: number;
    if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = items.length - 1;
    } else if (current < 0) {
      next = event.key === "ArrowDown" ? 0 : items.length - 1;
    } else {
      const delta = event.key === "ArrowDown" ? 1 : -1;
      next = (current + delta + items.length) % items.length;
    }
    items[next]?.focus();
  }

  const disabled = busy || cardId === null;
  const title =
    disabled && disabledReason
      ? disabledReason
      : "Bury, suspend, reset, inspect, or delete this card.";

  return (
    <div className={styles.chipWrap}>
      <button
        ref={triggerRef}
        className={styles.footerIcon}
        type="button"
        aria-label="Card actions"
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="card-actions-trigger"
        disabled={disabled}
        onClick={onToggle}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="3.2" r="1.4" fill="currentColor" />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" />
          <circle cx="8" cy="12.8" r="1.4" fill="currentColor" />
        </svg>
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        contentRef={menuRef}
        align="right"
        className={styles.actionsMenu}
        role="menu"
        ariaLabel="Card actions"
        testId="card-actions-menu"
        onKeyDown={handleKeyDown}
      >
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => run(buried ? onUnbury : onBury)}
          >
            <span>{buried ? "Unbury card" : "Bury card"}</span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => run(suspended ? onUnsuspend : onSuspend)}
          >
            <span>{suspended ? "Unsuspend card" : "Suspend card"}</span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              if (confirmReset) {
                run(onReset);
              } else {
                setConfirmReset(true);
              }
            }}
          >
            <span>
              {confirmReset ? "Confirm reset card" : "Reset card to new"}
            </span>
            {confirmReset ? null : (
              <span className={styles.menuHint}>history kept</span>
            )}
          </button>
          <div className={styles.divider} />
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => run(onCardInfo)}
          >
            <span>Card info…</span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => run(onReviewHistory)}
          >
            <span>Review history</span>
            <span className={styles.menuHint}>Alt+H</span>
          </button>
          <div className={styles.divider} />
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled || noteGuid === null}
            onClick={() => run(onCopyNoteGuid)}
          >
            <span>Copy note GUID</span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => run(onCopyCardId)}
          >
            <span>Copy card ID</span>
          </button>
          <div className={styles.divider} />
          <button
            className={`${styles.menuItem} ${styles.menuItemDanger}`}
            type="button"
            role="menuitem"
            disabled={disabled || noteGuid === null}
            onClick={() => {
              if (confirmDelete) {
                run(onDeleteNote);
              } else {
                setConfirmDelete(true);
              }
            }}
          >
            <span>
              {confirmDelete ? "Confirm delete note" : "Delete note…"}
            </span>
          </button>
          {confirmReset || confirmDelete ? (
            <p className={styles.menuConfirm} role="status">
              {confirmReset
                ? "Click again to reset this card to new."
                : "Click again to delete this note and its cards."}
            </p>
          ) : null}
      </AnchoredPopover>
    </div>
  );
}
