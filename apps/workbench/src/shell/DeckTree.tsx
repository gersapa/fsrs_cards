import type { DeckOut } from "@fsrs-cards/api-client";
import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  type DragEvent,
} from "react";

import { useServices } from "./PanelServicesContext";
import {
  buildDeckTree,
  canMoveDeck,
  canPlaceDeck,
  type DeckTreeNode,
} from "./deckTreeBuilder";
import styles from "./DeckTree.module.css";

type DropTarget = string | "root" | null;

interface InsertTarget {
  parentId: string | null;
  index: number;
}

export function DeckTree({ organize }: { organize: boolean }) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      client
        .listDecks()
        .then((list) => {
          if (!active) {
            return;
          }
          setDecks(list);
          setStatus("ready");
          setError(null);
        })
        .catch((caught: unknown) => {
          if (!active) {
            return;
          }
          setStatus("error");
          setError(
            caught instanceof Error ? caught.message : "Could not load decks.",
          );
        });
    };
    load();
    const offDecks = events.on("decks.changed", load);
    const offLibrary = events.on("library.changed", load);
    return () => {
      active = false;
      offDecks();
      offLibrary();
    };
  }, [client, events]);

  useEffect(() => {
    if (!organize) {
      setDraggingId(null);
      setDropTarget(null);
      setInsertTarget(null);
    }
  }, [organize]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );

  function siblingsOf(parentId: string | null): DeckOut[] {
    return decks
      .filter((deck) => deck.parent_id === parentId)
      .sort(
        (left, right) =>
          left.position - right.position || left.name.localeCompare(right.name),
      );
  }

  function toggle(deckId: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(deckId)) {
        next.delete(deckId);
      } else {
        next.add(deckId);
      }
      return next;
    });
  }

  function clearDrag() {
    setDraggingId(null);
    setDropTarget(null);
    setInsertTarget(null);
  }

  function startDrag(event: DragEvent, deckId: string) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", deckId);
    setDraggingId(deckId);
    setMoveError(null);
  }

  function dragOverDeck(event: DragEvent, parentId: string) {
    if (draggingId === null) {
      return;
    }
    const deck = deckById.get(draggingId);
    if (!deck || !canMoveDeck(deck, parentId, deckById)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(parentId);
    setInsertTarget(null);
  }

  function dragOverRoot(event: DragEvent) {
    if (draggingId === null) {
      return;
    }
    const deck = deckById.get(draggingId);
    if (!deck || !canMoveDeck(deck, null, deckById)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget("root");
    setInsertTarget(null);
  }

  function dragOverInsert(
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) {
    if (draggingId === null) {
      return;
    }
    const deck = deckById.get(draggingId);
    if (!deck || !canPlaceDeck(deck, parentId, deckById)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(null);
    setInsertTarget({ parentId, index });
  }

  function dropOnDeck(event: DragEvent, parentId: string) {
    event.preventDefault();
    const deckId = event.dataTransfer.getData("text/plain") || draggingId;
    if (deckId) {
      void moveDeck(deckId, parentId);
    }
    clearDrag();
  }

  function dropOnRoot(event: DragEvent) {
    event.preventDefault();
    const deckId = event.dataTransfer.getData("text/plain") || draggingId;
    if (deckId) {
      void moveDeck(deckId, null);
    }
    clearDrag();
  }

  function dropOnInsert(
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) {
    event.preventDefault();
    const deckId = event.dataTransfer.getData("text/plain") || draggingId;
    if (deckId) {
      void moveDeckToIndex(deckId, parentId, index);
    }
    clearDrag();
  }

  async function persistMove(
    deckId: string,
    parentId: string | null,
    position: number,
  ) {
    try {
      await client.moveDeck(deckId, { parent_id: parentId, position });
      if (parentId !== null) {
        setExpanded((current) => new Set(current).add(parentId));
      }
      events.emit("decks.changed", {});
    } catch (caught) {
      setMoveError(
        caught instanceof Error ? caught.message : "Could not move the deck.",
      );
    }
  }

  async function moveDeck(deckId: string, parentId: string | null) {
    const deck = deckById.get(deckId);
    if (!deck || !canMoveDeck(deck, parentId, deckById)) {
      return;
    }
    const position = siblingsOf(parentId).filter(
      (candidate) => candidate.deck_id !== deckId,
    ).length;
    await persistMove(deckId, parentId, position);
  }

  async function moveDeckToIndex(
    deckId: string,
    parentId: string | null,
    displayIndex: number,
  ) {
    const deck = deckById.get(deckId);
    if (!deck || !canPlaceDeck(deck, parentId, deckById)) {
      return;
    }
    const siblings = siblingsOf(parentId);
    const draggedIndex = siblings.findIndex(
      (candidate) => candidate.deck_id === deckId,
    );
    const adjusted =
      draggedIndex === -1 || displayIndex <= draggedIndex
        ? displayIndex
        : displayIndex - 1;
    const position = Math.max(
      0,
      Math.min(
        adjusted,
        siblings.length - (draggedIndex === -1 ? 0 : 1),
      ),
    );
    await persistMove(deckId, parentId, position);
  }

  if (status === "loading") {
    return <p className={styles.hint}>Loading decks…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  const roots = buildDeckTree(decks);
  if (roots.length === 0) {
    return <p className={styles.hint}>No decks yet.</p>;
  }
  const insertActive = (parentId: string | null, index: number) =>
    insertTarget?.parentId === parentId && insertTarget.index === index;
  return (
    <div className={styles.treeWrap}>
      {organize ? (
        <div
          className={`${styles.rootDrop} ${
            dropTarget === "root" ? styles.dropActive : ""
          }`}
          data-testid="deck-root-drop"
          onDragOver={dragOverRoot}
          onDragLeave={() =>
            setDropTarget((current) => (current === "root" ? null : current))
          }
          onDrop={dropOnRoot}
        >
          Top level
        </div>
      ) : null}
      {moveError ? (
        <p className={styles.error} role="alert">
          {moveError}
        </p>
      ) : null}
      <ul className={styles.tree} aria-label="Decks">
        {roots.map((node, index) => (
          <Fragment key={node.deck.deck_id}>
            {organize ? (
              <InsertZone
                parentId={null}
                index={index}
                active={insertActive(null, index)}
                testId={`deck-insert-before-${node.deck.deck_id}`}
                onOver={dragOverInsert}
                onLeave={(parentId, targetIndex) =>
                  setInsertTarget((current) =>
                    current?.parentId === parentId &&
                    current.index === targetIndex
                      ? null
                      : current,
                  )
                }
                onDrop={dropOnInsert}
              />
            ) : null}
            <DeckNode
              node={node}
              depth={0}
              expanded={expanded}
              onToggle={toggle}
              organize={organize}
              draggingId={draggingId}
              dropTarget={dropTarget}
              insertTarget={insertTarget}
              onDragStart={startDrag}
              onDragEnd={clearDrag}
              onDragOver={dragOverDeck}
              onDragLeave={(deckId) =>
                setDropTarget((current) =>
                  current === deckId ? null : current,
                )
              }
              onDrop={dropOnDeck}
              onInsertOver={dragOverInsert}
              onInsertLeave={(parentId, targetIndex) =>
                setInsertTarget((current) =>
                  current?.parentId === parentId &&
                  current.index === targetIndex
                    ? null
                    : current,
                )
              }
              onInsertDrop={dropOnInsert}
            />
          </Fragment>
        ))}
        {organize ? (
          <InsertZone
            parentId={null}
            index={roots.length}
            active={insertActive(null, roots.length)}
            testId="deck-insert-end-root"
            onOver={dragOverInsert}
            onLeave={(parentId, targetIndex) =>
              setInsertTarget((current) =>
                current?.parentId === parentId &&
                current.index === targetIndex
                  ? null
                  : current,
              )
            }
            onDrop={dropOnInsert}
          />
        ) : null}
      </ul>
      {organize ? (
        <p className={styles.hint}>
          Organize mode: drag onto a deck to nest; use the lines to reorder;
          drop on Top level to move out.
        </p>
      ) : null}
    </div>
  );
}

function InsertZone({
  parentId,
  index,
  active,
  testId,
  onOver,
  onLeave,
  onDrop,
}: {
  parentId: string | null;
  index: number;
  active: boolean;
  testId: string;
  onOver: (event: DragEvent, parentId: string | null, index: number) => void;
  onLeave: (parentId: string | null, index: number) => void;
  onDrop: (event: DragEvent, parentId: string | null, index: number) => void;
}) {
  return (
    <li
      className={`${styles.insertZone}${
        active ? ` ${styles.insertActive}` : ""
      }`}
      data-testid={testId}
      onDragOver={(event) => onOver(event, parentId, index)}
      onDragLeave={() => onLeave(parentId, index)}
      onDrop={(event) => onDrop(event, parentId, index)}
    />
  );
}

function DeckNode({
  node,
  depth,
  expanded,
  onToggle,
  organize,
  draggingId,
  dropTarget,
  insertTarget,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onInsertOver,
  onInsertLeave,
  onInsertDrop,
}: {
  node: DeckTreeNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (deckId: string) => void;
  organize: boolean;
  draggingId: string | null;
  dropTarget: DropTarget;
  insertTarget: InsertTarget | null;
  onDragStart: (event: DragEvent, deckId: string) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent, deckId: string) => void;
  onDragLeave: (deckId: string) => void;
  onDrop: (event: DragEvent, deckId: string) => void;
  onInsertOver: (
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) => void;
  onInsertLeave: (parentId: string | null, index: number) => void;
  onInsertDrop: (
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.deck.deck_id);
  const dragProps = organize
    ? {
        draggable: true,
        onDragStart: (event: DragEvent) =>
          onDragStart(event, node.deck.deck_id),
        onDragEnd,
        onDragOver: (event: DragEvent) =>
          onDragOver(event, node.deck.deck_id),
        onDragLeave: () => onDragLeave(node.deck.deck_id),
        onDrop: (event: DragEvent) => onDrop(event, node.deck.deck_id),
      }
    : {};
  const rowClass = [
    styles.row,
    dropTarget === node.deck.deck_id ? styles.dropActive : null,
    draggingId === node.deck.deck_id ? styles.dragging : null,
  ]
    .filter(Boolean)
    .join(" ");
  const labelClass = [
    styles.label,
    depth === 0 ? styles.rootLabel : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li>
      {hasChildren ? (
        <button
          type="button"
          className={rowClass}
          aria-expanded={isOpen}
          onClick={() => onToggle(node.deck.deck_id)}
          title={node.deck.name}
          data-deck-row={node.deck.deck_id}
          data-deck-name={node.deck.name}
          {...dragProps}
        >
          <span className={styles.chevron} aria-hidden="true">
            {isOpen ? "▾" : "▸"}
          </span>
          <span className={labelClass}>{node.deck.name}</span>
        </button>
      ) : (
        <div
          className={rowClass}
          title={node.deck.name}
          data-deck-row={node.deck.deck_id}
          data-deck-name={node.deck.name}
          {...dragProps}
        >
          <span className={styles.chevron} aria-hidden="true" />
          <span className={labelClass}>{node.deck.name}</span>
        </div>
      )}
      {hasChildren && isOpen ? (
        <ul className={styles.group}>
          {node.children.map((child, index) => (
            <Fragment key={child.deck.deck_id}>
              {organize ? (
                <InsertZone
                  parentId={node.deck.deck_id}
                  index={index}
                  active={
                    insertTarget?.parentId === node.deck.deck_id &&
                    insertTarget.index === index
                  }
                  testId={`deck-insert-before-${child.deck.deck_id}`}
                  onOver={onInsertOver}
                  onLeave={onInsertLeave}
                  onDrop={onInsertDrop}
                />
              ) : null}
              <DeckNode
                node={child}
                depth={depth + 1}
                expanded={expanded}
                onToggle={onToggle}
                organize={organize}
                draggingId={draggingId}
                dropTarget={dropTarget}
                insertTarget={insertTarget}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                onInsertOver={onInsertOver}
                onInsertLeave={onInsertLeave}
                onInsertDrop={onInsertDrop}
              />
            </Fragment>
          ))}
          {organize ? (
            <InsertZone
              parentId={node.deck.deck_id}
              index={node.children.length}
              active={
                insertTarget?.parentId === node.deck.deck_id &&
                insertTarget.index === node.children.length
              }
              testId={`deck-insert-end-${node.deck.deck_id}`}
              onOver={onInsertOver}
              onLeave={onInsertLeave}
              onDrop={onInsertDrop}
            />
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}
