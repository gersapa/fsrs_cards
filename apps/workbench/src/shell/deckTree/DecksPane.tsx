import { Fragment, useEffect, useMemo, useState } from "react";

import { sumRootCounts } from "../deckTreeBuilder";
import styles from "../DeckTree.module.css";
import {
  ALL_DECKS_SCOPE,
  getOverviewScope,
  subscribeOverviewScope,
} from "../overviewScope";
import { useServices } from "../PanelServicesContext";
import { DeckColumnHeader } from "./DeckColumnHeader";
import { DeckNode, InsertZone, useDeckTree } from "./DeckTreeProvider";
import { getDragState, setDragState, useDragFlag } from "./deckDragStore";

function UndoIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 7 4 12l5 5" />
      <path d="M5 12h9a5 5 0 0 1 0 10h-2" />
    </svg>
  );
}

/** The Decks section's body. The stack header supplies the title and chevron. */
export function DecksPane() {
  const rootDropActive = useDragFlag((drag) => drag.dropTarget === "root");
  const { events } = useServices();
  const {
    organize,
    status,
    error,
    actionError,
    moveError,
    roots,
    counts,
    effectiveColumns,
    gridTemplate,
    dragOverRoot,
    dropOnRoot,
    canUndo,
    undoBusy,
    undoLastMove,
  } = useDeckTree();
  const [scope, setScope] = useState(() => getOverviewScope());
  useEffect(
    () => subscribeOverviewScope(() => setScope(getOverviewScope())),
    [],
  );
  const allDecksActive = scope.deckId === null && scope.query === "";
  const allCounts = useMemo(
    () => sumRootCounts(roots, counts),
    [counts, roots],
  );

  if (status === "loading") {
    return <p className={styles.hint}>Loading decks…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }

  return (
    <>
      {organize ? (
        <div className={styles.organizeRow}>
          <div
            className={`${styles.rootDrop} ${
              rootDropActive ? styles.dropActive : ""
            }`}
            data-testid="deck-root-drop"
            onDragOver={dragOverRoot}
            onDragLeave={() => {
              if (getDragState().dropTarget === "root") {
                setDragState({ dropTarget: null });
              }
            }}
            onDrop={dropOnRoot}
          >
            Top level
          </div>
          <button
            type="button"
            className={styles.undoButton}
            aria-label="Undo last deck move"
            title="Undo last deck move"
            data-testid="deck-undo"
            disabled={!canUndo || undoBusy}
            onClick={() => void undoLastMove()}
          >
            <UndoIcon />
          </button>
        </div>
      ) : null}
      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}
      {moveError ? (
        <p className={styles.error} role="alert">
          {moveError}
        </p>
      ) : null}
      <DeckColumnHeader
        gridTemplate={gridTemplate}
        columns={effectiveColumns}
        sticky
        testId="deck-table-header"
      />
      <ul className={styles.tree} aria-label="Decks">
        <li>
          <div
            className={`${styles.deckRow}${
              allDecksActive ? ` ${styles.selectedRow}` : ""
            }`}
            style={{ gridTemplateColumns: gridTemplate }}
            data-testid="deck-all"
            data-selected={allDecksActive ? "true" : undefined}
            onClick={() =>
              events.emit("overview.scopeRequested", ALL_DECKS_SCOPE)
            }
          >
            <div className={styles.deckCell}>
              <span className={styles.disclosureSpacer} />
              <button
                type="button"
                className={styles.name}
                title="All decks"
                aria-current={allDecksActive ? "page" : undefined}
                onClick={(event) => {
                  event.stopPropagation();
                  events.emit("overview.scopeRequested", ALL_DECKS_SCOPE);
                }}
              >
                All decks
              </button>
            </div>
            {effectiveColumns.new ? (
              <span
                className={`${styles.count} ${styles.countNew}`}
                data-count-cell="new"
                data-zero={allCounts.new === 0 ? "true" : undefined}
              >
                {allCounts.new}
              </span>
            ) : null}
            {effectiveColumns.learn ? (
              <span
                className={`${styles.count} ${styles.countLearn}`}
                data-count-cell="learn"
                data-zero={allCounts.learn === 0 ? "true" : undefined}
              >
                {allCounts.learn}
              </span>
            ) : null}
            {effectiveColumns.due ? (
              <span
                className={`${styles.count} ${styles.countDue}`}
                data-count-cell="due"
                data-zero={allCounts.due === 0 ? "true" : undefined}
              >
                {allCounts.due}
              </span>
            ) : null}
          </div>
        </li>
        {roots.map((node, index) => (
          <Fragment key={node.deck.deck_id}>
            {organize ? (
              <InsertZone
                parentId={null}
                index={index}
                testId={`deck-insert-before-${node.deck.deck_id}`}
              />
            ) : null}
            <DeckNode node={node} depth={0} />
          </Fragment>
        ))}
        {organize ? (
          <InsertZone
            parentId={null}
            index={roots.length}
            testId="deck-insert-end-root"
          />
        ) : null}
      </ul>
      {roots.length === 0 ? (
        <p className={styles.hint}>No decks yet.</p>
      ) : null}
      {organize ? (
        <p className={styles.hint}>
          Organize decks mode: double-click a deck to grab it, drag onto a deck
          to nest, between lines to reorder, or onto Top level to move out.
        </p>
      ) : null}
    </>
  );
}
