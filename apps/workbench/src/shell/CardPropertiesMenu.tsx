import type {
  ImportanceLabelOut,
  NoteImportanceOut,
} from "@fsrs-cards/api-client";
import {
  Fragment,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

import styles from "./CardPropertiesMenu.module.css";
import { AnchoredPopover } from "./AnchoredPopover";

type ImportanceTier = "a" | "b" | "c";

/** The vertical sections of the menu, in visual order. */
export type CardPropertiesRow =
  | "importance"
  | "retention"
  | "note-type"
  | "card-type"
  | "deck";

const ROW_ORDER: CardPropertiesRow[] = [
  "importance",
  "retention",
  "note-type",
  "card-type",
  "deck",
];

interface MenuRow {
  id: CardPropertiesRow;
  items: HTMLButtonElement[];
}

function menuRows(container: HTMLElement): MenuRow[] {
  return ROW_ORDER.map((id) => ({
    id,
    items: Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        `[data-properties-row="${id}"]:not(:disabled)`,
      ),
    ),
  })).filter((row) => row.items.length > 0);
}

function rowTarget(row: MenuRow): HTMLButtonElement | undefined {
  return (
    row.items.find((item) => item.getAttribute("aria-checked") === "true") ??
    row.items[0]
  );
}

function focusRow(container: HTMLElement, id: CardPropertiesRow): void {
  const row = menuRows(container).find((entry) => entry.id === id);
  if (row) {
    rowTarget(row)?.focus();
  }
}

function formatWeight(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
}

/**
 * The footer `⋯` menu. Importance leads, then retention, then the three pickers.
 *
 * Up and Down move between rows and wrap at the ends; Left and Right stay
 * inside the focused row. Opening focuses the current importance tier, and a
 * picker opened from here returns focus to its row when it closes.
 */
export function CardPropertiesMenu({
  open,
  triggerRef,
  busy,
  retention,
  retentionMixed,
  retentionOptions,
  importance,
  importanceLabels,
  noteImportance,
  overridingCards,
  totalCards,
  noteTypeName,
  deckLabel,
  cardTypeLabel,
  focusRow: focusRequest,
  onFocusRowDone,
  initialFocus,
  onInitialFocusDone,
  onToggle,
  onClose,
  onRetention,
  onImportance,
  onOpenNoteType,
  onOpenDeck,
  onOpenCardType,
}: {
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  busy: boolean;
  retention: number | null;
  retentionMixed: boolean;
  retentionOptions: number[];
  importance: ImportanceTier | null;
  importanceLabels: ImportanceLabelOut[];
  noteImportance: NoteImportanceOut | null;
  overridingCards: number;
  totalCards: number;
  noteTypeName: string;
  deckLabel: string;
  cardTypeLabel: string;
  /** A row to focus instead of the current importance tier when the menu opens. */
  focusRow?: CardPropertiesRow | null;
  onFocusRowDone?: () => void;
  /** Keyboard shortcut opening: land on the resolved current importance tier. */
  initialFocus?: "importance" | null;
  onInitialFocusDone?: () => void;
  onToggle: () => void;
  onClose: () => void;
  onRetention: (value: number | null) => void;
  onImportance: (value: ImportanceTier | null) => void;
  onOpenNoteType: () => void;
  onOpenDeck: () => void;
  onOpenCardType: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onFocusRowDoneRef = useRef(onFocusRowDone);
  const onInitialFocusDoneRef = useRef(onInitialFocusDone);
  onFocusRowDoneRef.current = onFocusRowDone;
  onInitialFocusDoneRef.current = onInitialFocusDone;

  /**
   * The first Down enters the menu on the current importance tier: the note's
   * explicit tier, else the resolved default, else the first option.
   */
  function focusCurrentImportance(): void {
    const menu = menuRef.current;
    if (!menu) {
      return;
    }
    const row = menuRows(menu).find((entry) => entry.id === "importance");
    if (!row) {
      return;
    }
    const tier = importance ?? noteImportance?.tier ?? "c";
    const target =
      row.items.find((item) => item.dataset.tier === tier) ?? row.items[0];
    target?.focus();
  }

  // A return from a picker focuses the row it was opened from.
  useEffect(() => {
    if (!open || !focusRequest) {
      return;
    }
    const menu = menuRef.current;
    if (!menu) {
      return;
    }
    focusRow(menu, focusRequest);
    onFocusRowDoneRef.current?.();
  }, [open, focusRequest]);

  // Opening from the P shortcut lands on the tier the card resolves to, the
  // same place the trigger's first Down would go. The menu's options are
  // disabled while its data loads, so wait for that first.
  useEffect(() => {
    if (!open || initialFocus !== "importance") {
      onInitialFocusDoneRef.current?.();
      return;
    }
    if (busy) {
      return;
    }
    focusCurrentImportance();
    onInitialFocusDoneRef.current?.();
  }, [busy, open, initialFocus]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const container = event.currentTarget;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }

    const rows = menuRows(container);
    if (rows.length === 0) {
      return;
    }
    const current = container.ownerDocument
      .activeElement as HTMLElement | null;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const index = rows.findIndex(
        (row) =>
          current instanceof HTMLButtonElement && row.items.includes(current),
      );
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next =
        index < 0
          ? delta > 0
            ? 0
            : rows.length - 1
          : (index + delta + rows.length) % rows.length;
      rowTarget(rows[next]!)?.focus();
      return;
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const row = rows.find(
        (entry) =>
          current instanceof HTMLButtonElement && entry.items.includes(current),
      );
      if (!row || !(current instanceof HTMLButtonElement)) {
        return;
      }
      const index = row.items.indexOf(current);
      if (index < 0) {
        return;
      }
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next = Math.min(
        row.items.length - 1,
        Math.max(0, index + delta),
      );
      row.items[next]?.focus();
      return;
    }

    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const row =
        event.key === "Home" ? rows[0] : rows[rows.length - 1];
      if (row) {
        rowTarget(row)?.focus();
      }
    }
  }

  const sortedLabels = [...importanceLabels].sort((left, right) =>
    left.tier < right.tier ? -1 : left.tier > right.tier ? 1 : 0,
  );
  const sortedRetention = [...retentionOptions].sort(
    (left, right) => left - right,
  );

  return (
    <div className={styles.chipWrap}>
      <button
        ref={triggerRef}
        className={styles.footerIcon}
        type="button"
        aria-label="Card properties"
        title="Card properties (P)"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-keyshortcuts="P Alt+P"
        data-testid="card-properties-trigger"
        disabled={busy}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
            return;
          }
          event.preventDefault();
          if (!open) {
            onToggle();
            return;
          }
          if (event.key === "ArrowDown") {
            focusCurrentImportance();
            return;
          }
          const menu = menuRef.current;
          if (menu) {
            focusRow(menu, "deck");
          }
        }}
      >
        <svg width="17" height="17" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2 4.5h12M2 11.5h12"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <circle cx="6" cy="4.5" r="1.8" fill="currentColor" />
          <circle cx="10" cy="11.5" r="1.8" fill="currentColor" />
        </svg>
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        contentRef={menuRef}
        align="left"
        className={styles.propertiesMenu}
        role="menu"
        ariaLabel="Card properties"
        testId="card-properties-menu"
        onKeyDown={handleKeyDown}
      >
          <p className={styles.menuHeading}>Importance</p>
          <div
            className={styles.importanceRow}
            role="group"
            aria-label="Importance"
          >
            {sortedLabels.map((label) => (
              <button
                key={label.tier}
                className={styles.importanceBox}
                type="button"
                role="menuitemradio"
                aria-checked={importance === label.tier}
                aria-label={`${label.tier.toUpperCase()} — ${label.label}, weight ${formatWeight(label.value)}`}
                title={`${label.label} · ${formatWeight(label.value)}`}
                data-tier={label.tier}
                data-properties-row="importance"
                disabled={busy}
                onClick={() => {
                  onImportance(label.tier);
                  onClose();
                }}
              >
                {label.tier.toUpperCase()}
              </button>
            ))}
          </div>
          <p className={styles.weightLegend}>
            {sortedLabels.map((label, index) => (
              <Fragment key={label.tier}>
                {index > 0 ? <span className={styles.legendDot}>·</span> : null}
                <span
                  className={`${styles.legendPart}${
                    importance === label.tier ? ` ${styles.legendCurrent}` : ""
                  }`}
                >
                  <b>{label.tier.toUpperCase()}</b> {label.label}
                  <span className={styles.legendWeight}>
                    {formatWeight(label.value)}
                  </span>
                </span>
              </Fragment>
            ))}
            <span className={styles.legendNote}>
              Weights from the profile; higher ranks first.
            </span>
          </p>
          {importance === null ? (
            <p className={styles.propertiesHint}>
              {noteImportance
                ? `No note tier — using ${noteImportance.label} (${formatWeight(noteImportance.value)}).`
                : "No note tier — the profile default applies."}
            </p>
          ) : null}
          {overridingCards > 0 ? (
            <p className={styles.propertiesHint}>
              {overridingCards} of {totalCards} cards override this note.
            </p>
          ) : null}
          <div className={styles.divider} />
          <p className={styles.menuHeading}>Retention</p>
          <div
            className={styles.retentionRow}
            role="group"
            aria-label="Retention"
          >
            {sortedRetention.map((value) => (
              <button
                key={value}
                className={styles.retentionBox}
                type="button"
                role="menuitemradio"
                aria-checked={retention === value && !retentionMixed}
                data-properties-row="retention"
                disabled={busy}
                onClick={() => {
                  onRetention(value);
                  onClose();
                }}
              >
                {Math.round(value * 100)}%
              </button>
            ))}
            <button
              className={`${styles.retentionBox} ${styles.inheritBox}`}
              type="button"
              role="menuitemradio"
              aria-checked={retention === null && !retentionMixed}
              title="Inherit the profile's retention"
              data-properties-row="retention"
              disabled={busy}
              onClick={() => {
                onRetention(null);
                onClose();
              }}
            >
              Inherit
            </button>
          </div>
          <div className={styles.divider} />
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            data-properties-row="note-type"
            disabled={busy}
            onClick={onOpenNoteType}
          >
            <span>Note type</span>
            <span className={styles.menuHint}>{noteTypeName}</span>
            <span className={styles.menuChevron} aria-hidden="true">
              ›
            </span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            data-properties-row="card-type"
            disabled={busy}
            onClick={onOpenCardType}
          >
            <span>Card type</span>
            <span className={styles.menuHint}>{cardTypeLabel}</span>
            <span className={styles.menuChevron} aria-hidden="true">
              ›
            </span>
          </button>
          <button
            className={styles.menuItem}
            type="button"
            role="menuitem"
            data-properties-row="deck"
            disabled={busy}
            onClick={onOpenDeck}
          >
            <span>Deck</span>
            <span className={styles.menuHint}>{deckLabel}</span>
            <span className={styles.menuChevron} aria-hidden="true">
              ›
            </span>
          </button>
      </AnchoredPopover>
    </div>
  );
}
