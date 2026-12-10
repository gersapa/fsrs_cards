import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { ownerDocumentOf, ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
import {
  TRAIL_MODE_LABELS,
  trailMenuRows,
  type PeekSide,
  type ReviewHistoryEntry,
  type ReviewRegisterMode,
} from "./reviewPeekHistory";
import styles from "./ReviewPanel.module.css";

const MENU_MARGIN = 8;
const MENU_GAP = 6;

export interface ReviewHistoryFooterProps {
  entries: readonly ReviewHistoryEntry[];
  trailLength: number;
  peekIndex: number | null;
  canOlder: boolean;
  canNewer: boolean;
  onOlder: () => void;
  onNewer: () => void;
  onSelectEntry: (index: number) => void;
  onCurrent: () => void;
  onClear: () => void;
  ratingLabels: Readonly<Record<number, string>>;
  timer: ReactNode;
}

/**
 * Footer of the review card: the back/forward trail for cards graded in this
 * app session on the left, the timer on the right. The counter opens a jump
 * list newest-first. The trail is hidden until there is something to compare,
 * so an empty footer never reads like a dead control.
 */
export function ReviewHistoryFooter({
  entries,
  trailLength,
  peekIndex,
  canOlder,
  canNewer,
  onOlder,
  onNewer,
  onSelectEntry,
  onCurrent,
  onClear,
  ratingLabels,
  timer,
}: ReviewHistoryFooterProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const peeking = peekIndex !== null;
  const label = peeking
    ? `Past card ${peekIndex + 1} of ${trailLength}`
    : `${trailLength} earlier`;

  // Clear history (here or in another pane) unmounts the trigger. A menu left
  // open in local state would reopen by itself with the next graded card.
  useEffect(() => {
    if (trailLength === 0) {
      setMenuOpen(false);
    }
  }, [trailLength]);

  if (trailLength === 0 && timer == null) {
    return null;
  }

  return (
    <div className={styles.cardFooter} data-testid="review-history-footer">
      {trailLength > 0 ? (
        <div
          className={styles.historyGroup}
          role="group"
          aria-label="Review history"
        >
          <button
            className={styles.historyArrow}
            type="button"
            aria-label="Older graded card"
            aria-keyshortcuts="ArrowLeft"
            title="Older graded card (Left arrow)"
            disabled={!canOlder}
            onClick={onOlder}
          >
            ‹
          </button>
          <button
            ref={triggerRef}
            className={styles.historyCounter}
            type="button"
            aria-label={`Review history: ${label}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Jump to a graded card"
            data-testid="review-history-open"
            onClick={() => setMenuOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setMenuOpen(true);
              }
            }}
          >
            {label}
          </button>
          <button
            className={styles.historyArrow}
            type="button"
            aria-label={
              peeking
                ? "Newer graded card, or return to the current card"
                : "Newer graded card"
            }
            aria-keyshortcuts="ArrowRight"
            title="Newer graded card / return to current (Right arrow)"
            disabled={!canNewer}
            onClick={onNewer}
          >
            ›
          </button>
          {peeking ? <span className={styles.readonlyChip}>past card</span> : null}
        </div>
      ) : null}
      {timer}
      <ReviewTrailMenu
        open={menuOpen}
        entries={entries}
        peekIndex={peekIndex}
        ratingLabels={ratingLabels}
        triggerRef={triggerRef}
        onSelectEntry={onSelectEntry}
        onCurrent={onCurrent}
        onClear={onClear}
        onClose={() => setMenuOpen(false)}
      />
    </div>
  );
}

interface ReviewTrailMenuProps {
  open: boolean;
  entries: readonly ReviewHistoryEntry[];
  peekIndex: number | null;
  ratingLabels: Readonly<Record<number, string>>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onSelectEntry: (index: number) => void;
  onCurrent: () => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Portaled jump list so the card's `overflow: hidden` cannot clip it and a
 * detached pane keeps the menu in its own window. Rows are newest first; the
 * original trail index drives the same peek position as the arrows.
 */
function ReviewTrailMenu({
  open,
  entries,
  peekIndex,
  ratingLabels,
  triggerRef,
  onSelectEntry,
  onCurrent,
  onClear,
  onClose,
}: ReviewTrailMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const rows = useMemo(
    () => trailMenuRows(entries, ratingLabels),
    [entries, ratingLabels],
  );

  function closeAndRefocus() {
    onCloseRef.current();
    triggerRef.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) {
      return;
    }
    const win = ownerWindowOf(trigger);
    const compute = () => {
      const rect = trigger.getBoundingClientRect();
      const width = menu.offsetWidth;
      const room = Math.max(0, win.innerHeight - MENU_MARGIN * 2);
      const height = Math.min(menu.offsetHeight, room);
      const left = Math.max(
        MENU_MARGIN,
        Math.min(rect.left, win.innerWidth - width - MENU_MARGIN),
      );
      const aboveSpace = rect.top - MENU_GAP - MENU_MARGIN;
      const belowSpace = win.innerHeight - rect.bottom - MENU_GAP - MENU_MARGIN;
      const openAbove = aboveSpace >= height || aboveSpace >= belowSpace;
      const preferred = openAbove
        ? rect.top - height - MENU_GAP
        : rect.bottom + MENU_GAP;
      const top = Math.max(
        MENU_MARGIN,
        Math.min(preferred, win.innerHeight - height - MENU_MARGIN),
      );
      setPosition({
        position: "fixed",
        top,
        left,
        right: "auto",
        bottom: "auto",
        opacity: 1,
        maxHeight: room,
        overflowY: "auto",
      });
    };
    compute();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => compute());
    observer?.observe(menu);
    win.addEventListener("resize", compute);
    win.addEventListener("scroll", compute, true);
    return () => {
      observer?.disconnect();
      win.removeEventListener("resize", compute);
      win.removeEventListener("scroll", compute, true);
    };
  }, [open, triggerRef]);

  // Focus the first actionable row when the menu opens, so arrows and Escape
  // work without a mouse.
  useEffect(() => {
    if (!open) {
      return;
    }
    const first = menuRef.current?.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    );
    first?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    const doc = ownerDocumentOf(trigger ?? menu);
    const win = ownerWindowOf(trigger ?? menu);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (menu?.contains(target) || trigger?.contains(target)) {
        return;
      }
      onCloseRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      // The jump list is the innermost Escape layer: keep Review's Escape
      // hierarchy from also abandoning the card.
      event.preventDefault();
      event.stopPropagation();
      closeAndRefocus();
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menu?.contains(target)) {
        return;
      }
      onCloseRef.current();
    };
    const onResize = () => onCloseRef.current();
    // Opening the menu can itself scroll the footer into view; attach the
    // scroll closer after that first frame.
    const scrollTimer = window.setTimeout(() => {
      doc.addEventListener("scroll", onScroll, true);
    }, 0);
    doc.addEventListener("pointerdown", onPointer);
    doc.addEventListener("keydown", onKey, true);
    win.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(scrollTimer);
      doc.removeEventListener("pointerdown", onPointer);
      doc.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", onResize);
    };
  }, [open, triggerRef]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRefocus();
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
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) {
      return;
    }
    event.preventDefault();
    const active = event.currentTarget.ownerDocument.activeElement;
    const current = items.findIndex((item) => item === active);
    let next: number;
    if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = items.length - 1;
    } else if (event.key === "ArrowDown") {
      next = current < 0 ? 0 : (current + 1) % items.length;
    } else {
      next = current <= 0 ? items.length - 1 : current - 1;
    }
    items[next]?.focus({ preventScroll: true });
  }

  if (!open) {
    return null;
  }
  const trigger = triggerRef.current;
  if (!trigger) {
    return null;
  }

  return createPortal(
    <div
      ref={menuRef}
      className={styles.trailMenu}
      style={
        position ?? {
          position: "fixed",
          top: 0,
          left: 0,
          // Hidden by opacity, not visibility: the focus effect runs before
          // the positioning state has rendered.
          opacity: 0,
        }
      }
      role="menu"
      aria-label="Graded card history"
      data-testid="review-trail-menu"
      onKeyDown={handleMenuKeyDown}
    >
      <button
        type="button"
        role="menuitem"
        className={`${styles.trailRow} ${styles.trailRowCurrent}`}
        data-testid="review-trail-current"
        aria-disabled={peekIndex === null}
        disabled={peekIndex === null}
        onClick={() => {
          onCurrent();
          closeAndRefocus();
        }}
      >
        <span className={styles.trailRowLabel}>Current card</span>
        <span className={styles.trailMeta}>Live</span>
      </button>
      <div className={styles.trailSeparator} role="separator" />
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          role="menuitem"
          className={styles.trailRow}
          data-testid="review-trail-row"
          aria-current={row.index === peekIndex ? "true" : undefined}
          onClick={() => {
            onSelectEntry(row.index);
            closeAndRefocus();
          }}
        >
          <span className={styles.trailRowLabel} title={row.label}>
            {row.label}
          </span>
          <span className={styles.trailMeta}>
            <span className={styles.trailRating}>{row.ratingLabel}</span>
            {row.modeLabel ? (
              <span className={styles.trailModeChip}>{row.modeLabel}</span>
            ) : (
              <span className={styles.trailModeChipEmpty} aria-hidden="true" />
            )}
            <span className={styles.trailTime}>{row.time}</span>
          </span>
        </button>
      ))}
      <div className={styles.trailSeparator} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={`${styles.trailRow} ${styles.trailRowClear}`}
        data-testid="review-trail-clear"
        onClick={() => {
          // Clearing removes the trigger itself, so return focus to the Review
          // surface instead of a footer button that is about to unmount.
          const owner = ownerDocumentOf(triggerRef.current);
          onClear();
          onCloseRef.current();
          owner
            .querySelector<HTMLElement>('[data-testid="review-panel"]')
            ?.focus({ preventScroll: true });
        }}
      >
        <span className={styles.trailRowLabel}>Clear history</span>
      </button>
    </div>,
    portalTargetOf(trigger),
  );
}

export interface ReviewPeekBannerProps {
  position: number;
  total: number;
  ratingLabel: string | null;
  mode?: ReviewRegisterMode;
  side: PeekSide;
  onSideChange: (side: PeekSide) => void;
}

/**
 * Marks the surface as an earlier card and gives it its own Front/Back
 * control, independent of the live card's face.
 */
export function ReviewPeekBanner({
  position,
  total,
  ratingLabel,
  mode = null,
  side,
  onSideChange,
}: ReviewPeekBannerProps) {
  return (
    <div className={styles.peekBanner} data-testid="review-peek">
      <span className={styles.peekLabel} role="status" aria-live="polite">
        Past card {position} of {total}
        {ratingLabel ? ` · rated ${ratingLabel}` : ""} ·{" "}
        {side === "front" ? "question side" : "answer side"} · past card
      </span>
      {mode ? (
        <span className={styles.peekModeChip} data-testid="review-peek-mode">
          {TRAIL_MODE_LABELS[mode]}
        </span>
      ) : null}
      <span className={styles.sideLabel}>Side</span>
      <div className={styles.segmented} role="group" aria-label="Past card side">
        <button
          type="button"
          className={`${styles.segment} ${
            side === "front" ? styles.segmentActive : ""
          }`}
          aria-pressed={side === "front"}
          data-testid="review-peek-side-front"
          onClick={() => onSideChange("front")}
        >
          Front
        </button>
        <button
          type="button"
          className={`${styles.segment} ${
            side === "back" ? styles.segmentActive : ""
          }`}
          aria-pressed={side === "back"}
          data-testid="review-peek-side-back"
          onClick={() => onSideChange("back")}
        >
          Back
        </button>
      </div>
      <span className={styles.peekHint}>Space or Enter flips the side</span>
    </div>
  );
}
