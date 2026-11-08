import { Fragment } from "react";

import styles from "../DeckTree.module.css";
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
  const {
    organize,
    status,
    error,
    actionError,
    moveError,
    roots,
    effectiveColumns,
    gridTemplate,
    dragOverRoot,
    dropOnRoot,
    canUndo,
    undoBusy,
    undoLastMove,
  } = useDeckTree();

  if (status === "loading") {
    return <p className={styles.hint}>Loading decks…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  if (roots.length === 0) {
    return <p className={styles.hint}>No decks yet.</p>;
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
      <div
        className={`${styles.tableHeader} ${styles.stickyHeader}`}
        style={{ gridTemplateColumns: gridTemplate }}
        role="row"
        data-testid="deck-table-header"
      >
        <span aria-hidden="true" />
        {effectiveColumns.new ? (
          <span className={styles.headerCount}>New</span>
        ) : null}
        {effectiveColumns.learn ? (
          <span className={styles.headerCount}>Learn</span>
        ) : null}
        {effectiveColumns.due ? (
          <span className={styles.headerCount}>Due</span>
        ) : null}
      </div>
      <ul className={styles.tree} aria-label="Decks">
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
      {organize ? (
        <p className={styles.hint}>
          Organize mode: double-click a deck to grab it, drag onto a deck to
          nest, between lines to reorder, or onto Top level to move out.
        </p>
      ) : null}
    </>
  );
}
