import type { DeckOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { deckPathLabel } from "../deckPath";
import { useServices } from "../PanelServicesContext";
import { deckSearch } from "../searchSyntax";
import styles from "../DeckTree.module.css";
import { DeckColumnHeader } from "./DeckColumnHeader";
import { useDeckTree } from "./DeckTreeProvider";

interface PinnedMenu {
  x: number;
  y: number;
  deck: DeckOut;
}

const ZERO_COUNTS = {
  new: 0,
  learn: 0,
  due: 0,
  total: 0,
  mature: 0,
  young: 0,
};

function PinIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
      <path d="M12 15v6" />
    </svg>
  );
}

/** The Pinned section's body. The stack header supplies the title and chevron. */
export function PinnedDecksPane() {
  const { events } = useServices();
  const {
    status,
    error,
    pinnedRows,
    counts,
    selectedDeckIds,
    gridTemplate,
    effectiveColumns,
    deckById,
    activateDeck,
    togglePin,
    canUndoPin,
    canRedoPin,
    undoPin,
    redoPin,
  } = useDeckTree();
  const [menu, setMenu] = useState<PinnedMenu | null>(null);

  if (status === "loading") {
    return <p className={styles.hint}>Loading decks…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  if (pinnedRows.length === 0) {
    return (
      <p className={styles.pinnedHint}>
        Pin a deck from its right-click menu to keep it here.
      </p>
    );
  }

  const menuItems: ContextMenuItem[] = menu
    ? [
        {
          label: "Open in Browser",
          onSelect: () => {
            const deck = menu.deck;
            events.emit("browse.searchRequested", {
              query: deckSearch(deckPathLabel(deck, deckById)),
            });
          },
        },
        {
          label: "Unpin deck",
          onSelect: () => togglePin(menu.deck.deck_id),
        },
        {
          label: "Undo",
          onSelect: undoPin,
          disabled: !canUndoPin,
          testId: "pinned-undo",
        },
        {
          label: "Redo",
          onSelect: redoPin,
          disabled: !canRedoPin,
          testId: "pinned-redo",
        },
      ]
    : [];

  return (
    <>
      <DeckColumnHeader
        gridTemplate={gridTemplate}
        columns={effectiveColumns}
        trailingPinColumn
        sticky
        testId="deck-pinned-table-header"
      />
      <ul className={styles.pinnedList}>
        {pinnedRows.map((deck: DeckOut) => {
          const count = counts.get(deck.deck_id) ?? ZERO_COUNTS;
          const path = deckPathLabel(deck, deckById);
          return (
            <li key={deck.deck_id}>
              <div
                className={`${styles.deckRow} ${
                  selectedDeckIds.has(deck.deck_id) ? styles.selectedRow : ""
                }`}
                style={{ gridTemplateColumns: `${gridTemplate} 20px` }}
                data-pinned-deck={deck.deck_id}
                onClick={(event) => {
                  if ((event.target as Element).closest("button")) {
                    return;
                  }
                  activateDeck(deck.deck_id, event);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({
                    x: event.clientX,
                    y: event.clientY,
                    deck,
                  });
                }}
              >
                <div className={styles.deckCell}>
                  <span className={styles.disclosureSpacer} />
                  <button
                    type="button"
                    className={styles.name}
                    title={path}
                    onClick={(event) => activateDeck(deck.deck_id, event)}
                  >
                    {deck.name}
                  </button>
                </div>
                {effectiveColumns.new ? (
                  <span
                    className={`${styles.count} ${styles.countNew}`}
                    data-count-cell="new"
                    data-zero={count.new === 0 ? "true" : undefined}
                  >
                    {count.new}
                  </span>
                ) : null}
                {effectiveColumns.learn ? (
                  <span
                    className={`${styles.count} ${styles.countLearn}`}
                    data-count-cell="learn"
                    data-zero={count.learn === 0 ? "true" : undefined}
                  >
                    {count.learn}
                  </span>
                ) : null}
                {effectiveColumns.due ? (
                  <span
                    className={`${styles.count} ${styles.countDue}`}
                    data-count-cell="due"
                    data-zero={count.due === 0 ? "true" : undefined}
                  >
                    {count.due}
                  </span>
                ) : null}
                <div className={styles.pinCell}>
                  <button
                    type="button"
                    className={styles.pinButton}
                    aria-label={`Unpin ${path}`}
                    title={`Unpin ${path}`}
                    onClick={() => togglePin(deck.deck_id)}
                  >
                    <PinIcon />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
        {menu ? (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            label={`Actions for ${menu.deck.name}`}
            items={menuItems}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </ul>
    </>
  );
}
