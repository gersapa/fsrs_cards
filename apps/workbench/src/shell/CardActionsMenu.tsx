import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  RefObject,
} from "react";

import { AnchoredPopover } from "./AnchoredPopover";
import { HelpButton } from "./HelpButton";
import { ownerDocumentOf } from "./portalTarget";
import {
  CARD_ACTION_MNEMONICS,
  CARD_ACTION_TABS,
  cardActionMnemonicAvailability,
  edgeCardActionsTab,
  nextCardActionsRowIndex,
  nextCardActionsTab,
  resolveCardActionMnemonic,
  splitMnemonicLabel,
  type CardActionMnemonic,
  type CardActionsTab,
} from "./cardActionsMenuModel";
import styles from "./CardActionsMenu.module.css";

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

/** Enabled entries in one panel, in DOM order. */
function menuItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (container === null) {
    return [];
  }
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  );
}

function focusItem(item: HTMLButtonElement | undefined): void {
  item?.focus();
}

/**
 * A menu row label with its access key underlined. The letter is marked with
 * `data-mnemonic` so tests can assert it without depending on CSS classes.
 */
function MnemonicLabel({
  label,
  mnemonic,
}: {
  label: string;
  mnemonic: CardActionMnemonic | null;
}) {
  const parts =
    mnemonic === null
      ? null
      : splitMnemonicLabel(label, CARD_ACTION_MNEMONICS[mnemonic]);
  if (parts === null) {
    return <span>{label}</span>;
  }
  return (
    <span>
      {parts.before}
      <span className={styles.mnemonic} data-mnemonic={mnemonic}>
        {parts.match}
      </span>
      {parts.after}
    </span>
  );
}

export interface CardActionsMenuProps {
  /** The host owns the dialog's open state so M can toggle it. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  cardState: number;
  buried: boolean;
  suspended: boolean;
  noteSuspended: boolean;
  marked: boolean;
  busy: boolean;
  /** The latest grade's rating label, or null when there is nothing to undo. */
  undoLabel: string | null;
  onUndo: () => void;
  onBuryCard: () => void;
  onSkipCard: () => void;
  /** Cram holds a local queue that cannot be reordered by the server. */
  skipDisabled?: boolean;
  skipDisabledReason?: string;
  onResetCard: () => void;
  onDeleteCard: () => void;
  onOpenReschedule: () => void;
  onToggleSuspend: () => void;
  onReviewHistory: () => void;
  onEdit: () => void;
  onToggleMarked: () => void;
  onBuryNote: () => void;
  onToggleNoteSuspended: () => void;
  onCreateCopy: () => void;
  /** Opens the assistant with this card attached. */
  onExplain: () => void;
  /** Opens the assistant asking for a clarity rewrite of this card. */
  onRewrite: () => void;
  /** Copies the card's identifier, when one is available. */
  cardId: string | null;
  noteGuid: string | null;
  onCopyCardId: () => void;
  onCopyNoteGuid: () => void;
  /** Optional host-specific trigger styling and disabled state. */
  triggerClassName?: string;
  triggerDisabled?: boolean;
  triggerTitle?: string;
  /** Portal the menu to the document so host overflow cannot clip it. */
  portal?: boolean;
  onDeleteNote: () => void;
  onDeckOptions: (() => void) | null;
  /** A tab to reopen on, used when a child window returns here. */
  initialTab?: CardActionsTab | null;
  /** Called once `initialTab` has been applied. */
  onInitialTabApplied?: () => void;
}

/** The Card tab's sub-view; the other tabs show their action list directly. */
type View = "tab" | "assistant";

export function CardActionsMenu(props: CardActionsMenuProps) {
  const { open } = props;
  const [tab, setTab] = useState<CardActionsTab>("card");
  const [view, setView] = useState<View>("tab");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const ownTriggerRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = props.triggerRef ?? ownTriggerRef;
  const menuRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<CardActionsTab, HTMLButtonElement | null>>>(
    {},
  );
  const panelRefs = useRef<Partial<Record<CardActionsTab, HTMLDivElement | null>>>(
    {},
  );
  // The tab whose first row takes focus after the next render: a view change
  // unmounts the focused entry, and a child window can reopen the menu on
  // another tab.
  const pendingFocusRef = useRef<CardActionsTab | null>(null);
  const onInitialTabAppliedRef = useRef(props.onInitialTabApplied);
  onInitialTabAppliedRef.current = props.onInitialTabApplied;

  function close() {
    props.onOpenChange(false);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        triggerRef.current?.focus();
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
      pendingFocusRef.current = null;
      setTab("card");
      setView("tab");
      setConfirmDelete(false);
      setConfirmDeleteCard(false);
      setConfirmReset(false);
    }
  }, [open]);

  // A child window that opened from this menu reopens it on the tab it left.
  useEffect(() => {
    if (!open || props.initialTab == null) {
      return;
    }
    pendingFocusRef.current = props.initialTab;
    setTab(props.initialTab);
    setView("tab");
    setConfirmDelete(false);
    setConfirmDeleteCard(false);
    setConfirmReset(false);
    onInitialTabAppliedRef.current?.();
  }, [open, props.initialTab]);

  // Opening the popover lands keyboard focus on the selected tab, so the
  // tab strip is the first thing a keyboard user can move through.
  useEffect(() => {
    if (open) {
      tabRefs.current[tab]?.focus();
    }
  }, [open, tab]);

  // A view change unmounts the entry that opened it (Back unmounts itself),
  // so move focus to the first row of the new view once it has rendered.
  useEffect(() => {
    if (!open || pendingFocusRef.current === null) {
      return;
    }
    if (pendingFocusRef.current !== tab) {
      return;
    }
    pendingFocusRef.current = null;
    focusFirstItem();
  }, [open, tab, view]);

  function focusTab() {
    tabRefs.current[tab]?.focus();
  }

  function panelItems(): HTMLButtonElement[] {
    return menuItems(panelRefs.current[tab] ?? null);
  }

  function focusFirstItem() {
    focusItem(panelItems()[0]);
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
    pendingFocusRef.current = tab;
    setView(next);
  }

  function backToTab() {
    pendingFocusRef.current = tab;
    setView("tab");
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = panelItems();
      if (items.length === 0) {
        return;
      }
      focusItem(event.key === "ArrowDown" ? items[0] : items[items.length - 1]);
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
    const items = menuItems(event.currentTarget);
    const active = event.currentTarget.ownerDocument.activeElement;
    const index =
      active instanceof HTMLButtonElement ? items.indexOf(active) : -1;

    // No horizontal rows remain in these panels; keep Left/Right from stepping
    // through review history and leave tab switching to the tab strip.
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      return;
    }

    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "Home" ||
      key === "End"
    ) {
      event.preventDefault();
      const next = nextCardActionsRowIndex(index, items.length, key);
      if (next < 0) {
        focusTab();
      } else {
        focusItem(items[next]);
      }
    }
  }

  // The Card tab's access keys. They only exist while this menu is open, so a
  // bare U/B/R never reaches the card surface. Note, Deck, Media, and the
  // Assistant view keep their arrows and Space/Enter only.
  function handleMnemonicKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (tab !== "card" || view !== "tab") {
      return;
    }
    const mnemonic = resolveCardActionMnemonic(
      {
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.nativeEvent.isComposing,
        altGraph: event.nativeEvent.getModifierState?.("AltGraph") ?? false,
        defaultPrevented: event.defaultPrevented,
      },
      cardActionMnemonicAvailability(
        props.undoLabel,
        props.cardState,
        !props.skipDisabled,
      ),
    );
    if (mnemonic === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (mnemonic === "undo") {
      run(props.onUndo);
    } else if (mnemonic === "bury") {
      run(props.onBuryCard);
    } else if (mnemonic === "skip") {
      run(props.onSkipCard);
    } else {
      run(props.onOpenReschedule);
    }
  }

  const rescheduleDisabled = props.cardState === 0;
  const undoAvailable = props.undoLabel !== null;

  const menuBody = (
    <>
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
                <button
                  className={styles.item}
                  type="button"
                  disabled={props.undoLabel === null}
                  aria-keyshortcuts={undoAvailable ? "U" : undefined}
                  title={
                    props.undoLabel === null
                      ? "No grade to undo"
                      : "Undo the latest grade and return to the card"
                  }
                  onClick={() => run(props.onUndo)}
                >
                  <MnemonicLabel
                    label="Undo grade"
                    mnemonic={undoAvailable ? "undo" : null}
                  />
                  {props.undoLabel === null ? null : (
                    <span className={styles.itemHint}>{props.undoLabel}</span>
                  )}
                </button>
                <button
                  className={styles.item}
                  type="button"
                  aria-keyshortcuts="B"
                  onClick={() => run(props.onBuryCard)}
                >
                  <MnemonicLabel
                    label={
                      props.buried ? "Bury until tomorrow (buried)" : "Bury card"
                    }
                    mnemonic="bury"
                  />
                </button>
                <button
                  className={styles.item}
                  type="button"
                  disabled={props.skipDisabled}
                  aria-keyshortcuts={props.skipDisabled ? undefined : "K"}
                  title={
                    props.skipDisabled
                      ? (props.skipDisabledReason ??
                        "Skip is not available in Cram.")
                      : "Move this card back in today's queue"
                  }
                  onClick={() => run(props.onSkipCard)}
                >
                  <MnemonicLabel
                    label="Skip…"
                    mnemonic={props.skipDisabled ? null : "skip"}
                  />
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
                  aria-keyshortcuts={rescheduleDisabled ? undefined : "R"}
                  title={
                    rescheduleDisabled
                      ? "New cards are introduced by the new-card limit."
                      : "Reschedule this card's due day"
                  }
                  onClick={() => run(props.onOpenReschedule)}
                >
                  <MnemonicLabel
                    label="Reschedule…"
                    mnemonic={rescheduleDisabled ? null : "reschedule"}
                  />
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
                  onClick={() => run(props.onReviewHistory)}
                >
                  <span>Review history</span>
                  <span className={styles.itemHint}>Alt+H</span>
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
                <button
                  className={styles.item}
                  type="button"
                  disabled={props.busy || props.cardId === null}
                  title={
                    props.cardId === null
                      ? "No saved card to copy yet."
                      : "Copy this card's ID to the clipboard"
                  }
                  onClick={() => run(props.onCopyCardId)}
                >
                  <span>Copy card ID</span>
                </button>
                <div className={styles.divider} />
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
                disabled={props.busy || props.noteGuid === null}
                title={
                  props.noteGuid === null
                    ? "No saved note to copy yet."
                    : "Copy this note's GUID to the clipboard"
                }
                onClick={() => run(props.onCopyNoteGuid)}
              >
                <span>Copy note GUID</span>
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
    </>
  );

  return (
    <div className={styles.anchor} ref={rootRef}>
      <button
        ref={triggerRef}
        className={props.triggerClassName ?? styles.trigger}
        type="button"
        aria-label="Card actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="M Alt+M"
        title={props.triggerTitle ?? "Card actions (M)"}
        data-testid="card-actions-trigger"
        disabled={props.busy || props.triggerDisabled}
        onClick={() => props.onOpenChange(!open)}
      >
        ⋮
      </button>

      {open ? (
        props.portal ? (
          <AnchoredPopover
            open={open}
            anchorRef={triggerRef}
            contentRef={menuRef}
            align="right"
            className={styles.menu}
            style={{ padding: 0, minWidth: 0 }}
            role="dialog"
            ariaLabel="Card actions"
            testId="card-actions-menu"
            onKeyDown={handleMnemonicKeyDown}
          >
            {menuBody}
          </AnchoredPopover>
        ) : (
          <div
            className={styles.menu}
            role="dialog"
            aria-label="Card actions"
            data-testid="card-actions-menu"
            onKeyDown={handleMnemonicKeyDown}
          >
            {menuBody}
          </div>
        )
      ) : null}
    </div>
  );
}
