import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  RefObject,
} from "react";

import { FLAG_OPTIONS } from "../../shell/flags";
import { HelpButton } from "../../shell/HelpButton";
import { ownerDocumentOf } from "../../shell/portalTarget";
import {
  CARD_ACTION_TABS,
  edgeCardActionsTab,
  nextCardActionsItemIndex,
  nextCardActionsTab,
  type CardActionsTab,
} from "./cardActionsMenuModel";
import styles from "./CardActionsMenu.module.css";

const FALLBACK_IMPORTANCE_LABELS = [
  { tier: "a" as const, label: "Vital", value: 9 },
  { tier: "b" as const, label: "High-Yield", value: 5 },
  { tier: "c" as const, label: "Testable", value: 2 },
];

// Reminders for the future audio pipeline. The workbench has no playback or
// recording yet, so these stay disabled instead of disappearing from the menu.
const AUDIO_PLACEHOLDERS = [
  "Replay audio",
  "Pause audio",
  "Audio -5s",
  "Audio +5s",
  "Record own voice",
  "Replay own voice",
] as const;

/** Enabled buttons inside one panel, in DOM order. */
function enabledItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (container === null) {
    return [];
  }
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  );
}

export interface CardActionsMenuProps {
  /** The host owns the dialog's open state so M can toggle it. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  cardState: number;
  flag: number;
  buried: boolean;
  suspended: boolean;
  noteSuspended: boolean;
  marked: boolean;
  importanceTier: "a" | "b" | "c";
  importanceOverridden: boolean;
  importanceLabels: Array<{
    tier: "a" | "b" | "c";
    label: string;
    value: number;
  }>;
  retention: { retention: number; source: string } | null;
  retentionOptions: number[];
  busy: boolean;
  /** The latest grade's rating label, or null when there is nothing to undo. */
  undoLabel: string | null;
  onUndo: () => void;
  onFlag: (flag: number) => void;
  onBuryCard: () => void;
  onResetCard: () => void;
  onDeleteCard: () => void;
  onOpenReschedule: () => void;
  onToggleSuspend: () => void;
  onCardInfo: () => void;
  onReviewHistory: () => void;
  onPreviousCardInfo: (() => void) | null;
  onEdit: () => void;
  onToggleMarked: () => void;
  onBuryNote: () => void;
  onToggleNoteSuspended: () => void;
  onCreateCopy: () => void;
  /** Opens the assistant with this card attached. */
  onExplain: () => void;
  /** Opens the assistant asking for a clarity rewrite of this card. */
  onRewrite: () => void;
  onDeleteNote: () => void;
  onDeckOptions: (() => void) | null;
  onImportance: (tier: "a" | "b" | "c" | null) => void;
  onRetention: (retention: number | null) => void;
}

/** The Card tab's sub-views; the other tabs show their action list directly. */
type View = "tab" | "importance" | "retention" | "assistant";

export function CardActionsMenu(props: CardActionsMenuProps) {
  const { open } = props;
  const [tab, setTab] = useState<CardActionsTab>("card");
  const [view, setView] = useState<View>("tab");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<CardActionsTab, HTMLButtonElement | null>>>(
    {},
  );
  const panelRefs = useRef<Partial<Record<CardActionsTab, HTMLDivElement | null>>>(
    {},
  );
  // Set when a view change unmounts the entry that was focused.
  const pendingFocusRef = useRef(false);

  function close() {
    props.onOpenChange(false);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        props.triggerRef?.current?.focus();
      }
    };
    const doc = ownerDocumentOf(rootRef.current);
    doc.addEventListener("pointerdown", onPointerDown);
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      pendingFocusRef.current = false;
      setTab("card");
      setView("tab");
      setConfirmDelete(false);
      setConfirmDeleteCard(false);
      setConfirmReset(false);
    }
  }, [open]);

  // Opening the popover lands keyboard focus on the selected tab, so the
  // tab strip is the first thing a keyboard user can move through.
  useEffect(() => {
    if (open) {
      tabRefs.current[tab]?.focus();
    }
  }, [open, tab]);

  // A view change unmounts the entry that opened it (Back unmounts itself),
  // so move focus to the first enabled entry of the new view. Tab switches
  // started inside a panel take the same path, keeping focus in the list.
  useEffect(() => {
    if (!open || !pendingFocusRef.current) {
      return;
    }
    pendingFocusRef.current = false;
    focusFirstItem();
  }, [open, tab, view]);

  function focusFirstItem() {
    enabledItems(panelRefs.current[tab] ?? null)[0]?.focus();
  }

  function run(action: () => void) {
    action();
    close();
  }

  function selectTab(next: CardActionsTab) {
    setTab(next);
    setView("tab");
    setConfirmDelete(false);
    setConfirmDeleteCard(false);
    setConfirmReset(false);
  }

  function openView(next: Exclude<View, "tab">) {
    pendingFocusRef.current = true;
    setView(next);
  }

  function backToTab() {
    pendingFocusRef.current = true;
    setView("tab");
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const items = enabledItems(panelRefs.current[tab] ?? null);
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      (event.key === "ArrowDown" ? items[0] : items[items.length - 1])?.focus();
      return;
    }
    let next: CardActionsTab | null = null;
    if (event.key === "ArrowRight") {
      next = nextCardActionsTab(tab, 1);
    } else if (event.key === "ArrowLeft") {
      next = nextCardActionsTab(tab, -1);
    } else if (event.key === "Home") {
      next = edgeCardActionsTab("first");
    } else if (event.key === "End") {
      next = edgeCardActionsTab("last");
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  }

  function handlePanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const key = event.key;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      pendingFocusRef.current = true;
      selectTab(nextCardActionsTab(tab, key === "ArrowRight" ? 1 : -1));
      return;
    }
    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "Home" ||
      key === "End"
    ) {
      const items = enabledItems(event.currentTarget);
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      const current = items.indexOf(
        event.currentTarget.ownerDocument.activeElement as HTMLButtonElement,
      );
      const next = nextCardActionsItemIndex(current, items.length, key);
      if (next !== null) {
        items[next]?.focus();
      }
    }
  }

  const rescheduleDisabled = props.cardState === 0;
  const importanceEntries = props.importanceLabels.length
    ? [...props.importanceLabels].sort((left, right) =>
        left.tier < right.tier ? -1 : left.tier > right.tier ? 1 : 0,
      )
    : FALLBACK_IMPORTANCE_LABELS;
  const importanceCurrent = importanceEntries.find(
    (entry) => entry.tier === props.importanceTier,
  );

  return (
    <div className={styles.anchor} ref={rootRef}>
      <button
        ref={props.triggerRef}
        className={styles.trigger}
        type="button"
        aria-label="Card actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="M Alt+M"
        title="Card actions (M)"
        data-testid="card-actions-trigger"
        disabled={props.busy}
        onClick={() => props.onOpenChange(!open)}
      >
        ⋮
      </button>

      {open ? (
        <div className={styles.menu} role="dialog" aria-label="Card actions">
          <div className={styles.menuHeader}>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Card actions sections"
          >
            {CARD_ACTION_TABS.map((entry) => {
              const selected = entry.id === tab;
              return (
                <button
                  key={entry.id}
                  ref={(element) => {
                    tabRefs.current[entry.id] = element;
                  }}
                  id={`card-actions-tab-${entry.id}`}
                  className={`${styles.tab} ${selected ? styles.tabSelected : ""}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`card-actions-panel-${entry.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(entry.id)}
                  onKeyDown={handleTabKeyDown}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
          <HelpButton
            topic="review"
            subject="card actions"
            hint="Card, note, deck, and media actions for the current card."
          />
          </div>

          <div
            id="card-actions-panel-card"
            ref={(element) => {
              panelRefs.current.card = element;
            }}
            className={styles.panel}
            role="tabpanel"
            aria-labelledby="card-actions-tab-card"
            hidden={tab !== "card"}
            onKeyDown={handlePanelKeyDown}
          >
            {view === "tab" ? (
              <div className={styles.panelContent}>
                <div
                  className={styles.flagRow}
                  role="group"
                  aria-label="Flag card"
                >
                  <span>Flag card</span>
                  <span className={styles.flagSwatches}>
                    {FLAG_OPTIONS.map((option) => {
                      const current = props.flag === option.value;
                      return (
                        <button
                          key={option.value}
                          className={styles.flagSwatch}
                          type="button"
                          aria-label={`Flag ${option.name}`}
                          aria-pressed={current}
                          title={
                            current
                              ? `${option.name} flag (click to clear)`
                              : `${option.name} flag`
                          }
                          onClick={() =>
                            run(() => props.onFlag(current ? 0 : option.value))
                          }
                        >
                          <span
                            className={`${styles.flagDot} ${
                              styles[`flag${option.value}`]
                            } ${current ? styles.flagCurrent : ""}`}
                          />
                        </button>
                      );
                    })}
                  </span>
                </div>
                <button
                  className={styles.item}
                  type="button"
                  disabled={props.undoLabel === null}
                  title={
                    props.undoLabel === null
                      ? "No grade to undo"
                      : "Undo the latest grade and return to the card"
                  }
                  onClick={() => run(props.onUndo)}
                >
                  <span>Undo grade</span>
                  {props.undoLabel === null ? null : (
                    <span className={styles.itemHint}>{props.undoLabel}</span>
                  )}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onBuryCard)}
                >
                  <span>
                    {props.buried ? "Bury until tomorrow (buried)" : "Bury card"}
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => {
                    if (confirmReset) {
                      run(props.onResetCard);
                    } else {
                      setConfirmReset(true);
                    }
                  }}
                >
                  <span>
                    {confirmReset ? "Confirm reset card" : "Reset card to new"}
                  </span>
                  {confirmReset ? null : (
                    <span className={styles.itemHint}>history kept</span>
                  )}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  disabled={rescheduleDisabled}
                  title={
                    rescheduleDisabled
                      ? "New cards are introduced by the new-card limit."
                      : "Reschedule this card's due day"
                  }
                  onClick={() => run(props.onOpenReschedule)}
                >
                  <span>Reschedule…</span>
                  {rescheduleDisabled ? (
                    <span className={styles.itemHint}>new</span>
                  ) : null}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onToggleSuspend)}
                >
                  <span>
                    {props.suspended ? "Unsuspend card" : "Suspend card"}
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onCardInfo)}
                >
                  <span>Card info</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onReviewHistory)}
                >
                  <span>Review history</span>
                  <span className={styles.itemHint}>Alt+H</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  disabled={props.onPreviousCardInfo === null}
                  onClick={() => {
                    props.onPreviousCardInfo?.();
                    close();
                  }}
                >
                  <span>Previous card info</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  disabled
                  title="Forget card is planned; it will set the card back to new while keeping its review history."
                >
                  <span>Forget card</span>
                  <span className={styles.itemHint}>soon</span>
                </button>
                <div className={styles.divider} />
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => openView("importance")}
                >
                  <span>Importance</span>
                  <span className={styles.itemHint}>
                    {importanceCurrent
                      ? `${importanceCurrent.tier.toUpperCase()} · ${importanceCurrent.value.toFixed(1)}`
                      : props.importanceTier.toUpperCase()}
                    <span className={styles.itemArrow} aria-hidden="true">
                      {" "}
                      ›
                    </span>
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => openView("retention")}
                >
                  <span>Retention</span>
                  <span className={styles.itemHint}>
                    {props.retention
                      ? `${Math.round(props.retention.retention * 100)}%`
                      : "—"}
                    <span className={styles.itemArrow} aria-hidden="true">
                      {" "}
                      ›
                    </span>
                  </span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => openView("assistant")}
                >
                  <span>Assistant</span>
                  <span className={styles.itemArrow} aria-hidden="true">
                    ›
                  </span>
                </button>
                <div className={styles.divider} />
                <button
                  className={`${styles.item} ${styles.itemDanger}`}
                  type="button"
                  onClick={() => {
                    if (confirmDeleteCard) {
                      run(props.onDeleteCard);
                    } else {
                      setConfirmDeleteCard(true);
                    }
                  }}
                >
                  <span>
                    {confirmDeleteCard ? "Confirm delete card" : "Delete card"}
                  </span>
                  {confirmDeleteCard ? null : (
                    <span className={styles.itemHint}>
                      last card deletes note
                    </span>
                  )}
                </button>
              </div>
            ) : null}

            {view === "importance" ? (
              <div className={styles.panelContent}>
                <p className={styles.sectionTitle}>Importance</p>
                <div role="radiogroup" aria-label="Importance">
                  <button
                    className={styles.item}
                    type="button"
                    role="radio"
                    aria-checked={!props.importanceOverridden}
                    onClick={() => run(() => props.onImportance(null))}
                  >
                    <span>Use note importance</span>
                    <span className={styles.itemHint}>
                      {props.importanceOverridden ? "inherit" : "current"}
                    </span>
                  </button>
                  {importanceEntries.map((entry) => (
                    <button
                      key={entry.tier}
                      className={styles.item}
                      type="button"
                      role="radio"
                      aria-checked={
                        props.importanceOverridden &&
                        props.importanceTier === entry.tier
                      }
                      onClick={() => run(() => props.onImportance(entry.tier))}
                    >
                      <span>
                        {entry.tier.toUpperCase()} — {entry.label}
                      </span>
                      <span className={styles.itemHint}>
                        {entry.value.toFixed(1)}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  className={styles.item}
                  type="button"
                  onClick={backToTab}
                >
                  <span className={styles.itemArrow} aria-hidden="true">
                    ‹
                  </span>
                  <span>Back</span>
                </button>
              </div>
            ) : null}

            {view === "retention" ? (
              <div className={styles.panelContent}>
                <p className={styles.sectionTitle}>Retention</p>
                <div role="radiogroup" aria-label="Retention">
                  <button
                    className={styles.item}
                    type="button"
                    role="radio"
                    aria-checked={props.retention?.source !== "card"}
                    onClick={() => run(() => props.onRetention(null))}
                  >
                    <span>Inherit</span>
                    <span className={styles.itemHint}>
                      {props.retention
                        ? `${Math.round(props.retention.retention * 100)}% (${props.retention.source})`
                        : "—"}
                    </span>
                  </button>
                  <div className={styles.optionSeparator} />
                  <div className={styles.optionGrid}>
                    {[...props.retentionOptions]
                      .sort((left, right) => left - right)
                      .map((value) => {
                        const percent = Math.round(value * 100);
                        const current =
                          props.retention?.source === "card" &&
                          Math.round(props.retention.retention * 100) ===
                            percent;
                        return (
                          <button
                            key={percent}
                            className={styles.flagItem}
                            type="button"
                            role="radio"
                            aria-checked={current}
                            onClick={() => run(() => props.onRetention(value))}
                          >
                            <span>{percent}%</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
                <button
                  className={styles.item}
                  type="button"
                  onClick={backToTab}
                >
                  <span className={styles.itemArrow} aria-hidden="true">
                    ‹
                  </span>
                  <span>Back</span>
                </button>
              </div>
            ) : null}

            {view === "assistant" ? (
              <div className={styles.panelContent}>
                <p className={styles.sectionTitle}>Assistant</p>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onExplain)}
                >
                  <span>Explain this card</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={() => run(props.onRewrite)}
                >
                  <span>Rewrite for clarity</span>
                </button>
                <button
                  className={styles.item}
                  type="button"
                  onClick={backToTab}
                >
                  <span className={styles.itemArrow} aria-hidden="true">
                    ‹
                  </span>
                  <span>Back</span>
                </button>
              </div>
            ) : null}
          </div>

          <div
            id="card-actions-panel-note"
            ref={(element) => {
              panelRefs.current.note = element;
            }}
            className={styles.panel}
            role="tabpanel"
            aria-labelledby="card-actions-tab-note"
            hidden={tab !== "note"}
            onKeyDown={handlePanelKeyDown}
          >
            <div className={styles.panelContent}>
              <button
                className={styles.item}
                type="button"
                onClick={() => run(props.onEdit)}
              >
                <span>Edit note</span>
              </button>
              <button
                className={styles.item}
                type="button"
                onClick={() => run(props.onToggleMarked)}
              >
                <span>{props.marked ? "Unmark note" : "Mark note"}</span>
              </button>
              <button
                className={styles.item}
                type="button"
                onClick={() => run(props.onBuryNote)}
              >
                <span>Bury note</span>
              </button>
              <button
                className={styles.item}
                type="button"
                onClick={() => run(props.onToggleNoteSuspended)}
              >
                <span>
                  {props.noteSuspended ? "Unsuspend note" : "Suspend note"}
                </span>
              </button>
              <button
                className={styles.item}
                type="button"
                onClick={() => run(props.onCreateCopy)}
              >
                <span>Create copy</span>
              </button>
              <button
                className={styles.item}
                type="button"
                disabled
                title="Changing the note type from the reviewer is planned; the Notes editor already does it."
              >
                <span>Change note type…</span>
                <span className={styles.itemHint}>soon</span>
              </button>
              <div className={styles.divider} />
              <button
                className={`${styles.item} ${styles.itemDanger}`}
                type="button"
                onClick={() => {
                  if (confirmDelete) {
                    run(props.onDeleteNote);
                  } else {
                    setConfirmDelete(true);
                  }
                }}
              >
                <span>
                  {confirmDelete ? "Confirm delete note" : "Delete note"}
                </span>
              </button>
            </div>
          </div>

          <div
            id="card-actions-panel-deck"
            ref={(element) => {
              panelRefs.current.deck = element;
            }}
            className={styles.panel}
            role="tabpanel"
            aria-labelledby="card-actions-tab-deck"
            hidden={tab !== "deck"}
            onKeyDown={handlePanelKeyDown}
          >
            <div className={styles.panelContent}>
              <button
                className={styles.item}
                type="button"
                disabled={props.onDeckOptions === null}
                title={
                  props.onDeckOptions === null
                    ? "The card's deck is still loading."
                    : "Open this card's deck options"
                }
                onClick={() => {
                  props.onDeckOptions?.();
                  close();
                }}
              >
                <span>Options</span>
              </button>
            </div>
          </div>

          <div
            id="card-actions-panel-media"
            ref={(element) => {
              panelRefs.current.media = element;
            }}
            className={styles.panel}
            role="tabpanel"
            aria-labelledby="card-actions-tab-media"
            hidden={tab !== "media"}
            onKeyDown={handlePanelKeyDown}
          >
            <div className={styles.panelContent}>
              {AUDIO_PLACEHOLDERS.map((label) => (
                <button
                  key={label}
                  className={styles.item}
                  type="button"
                  aria-label={label}
                  disabled
                  title="Audio is not available yet; this entry is a placeholder."
                >
                  <span>{label}</span>
                  <span className={styles.itemHint}>soon</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
