import type { DeckOut } from "@fsrs-cards/api-client";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type DragEvent,
} from "react";

import { useServices } from "./PanelServicesContext";
import { createDeckPath, deckPathLabel, parseDeckPath } from "./deckPath";
import {
  buildDeckTree,
  canMoveDeck,
  canPlaceDeck,
  rollUpDeckCounts,
  type DeckCount,
  type DeckTreeNode,
} from "./deckTreeBuilder";
import type { DeckColumns } from "./layout/schema";
import styles from "./DeckTree.module.css";

type DropTarget = string | "root" | null;

interface InsertTarget {
  parentId: string | null;
  index: number;
}

type DeckPopover = { deckId: string; kind: "menu" | "options" } | null;

const ZERO_COUNTS: DeckCount = {
  new: 0,
  learn: 0,
  due: 0,
  total: 0,
  mature: 0,
  young: 0,
};

interface DeckTreeContextValue {
  organize: boolean;
  columns: DeckColumns;
  onColumnsChange: (next: DeckColumns) => void;
  counts: Map<string, DeckCount>;
  expanded: Set<string>;
  toggle: (deckId: string) => void;
  selectedDeckId: string | null;
  firstLevelAncestorId: string | null;
  selectDeck: (deckId: string) => void;
  openSummary: (deckId: string) => void;
  popover: DeckPopover;
  setPopover: (next: DeckPopover) => void;
  renameDeck: (deck: DeckOut) => void;
  exportDeck: (deck: DeckOut) => void;
  importDeck: (deck: DeckOut) => void;
  deleteDeck: (deck: DeckOut) => void;
  draggingId: string | null;
  dropTarget: DropTarget;
  insertTarget: InsertTarget | null;
  startDrag: (event: DragEvent, deckId: string) => void;
  endDrag: () => void;
  dragOverDeck: (event: DragEvent, parentId: string) => void;
  dragLeaveDeck: (deckId: string) => void;
  dropOnDeck: (event: DragEvent, parentId: string) => void;
  dragOverInsert: (
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) => void;
  dragLeaveInsert: (parentId: string | null, index: number) => void;
  dropOnInsert: (
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) => void;
}

const DeckTreeContext = createContext<DeckTreeContextValue | null>(null);

function useDeckTree(): DeckTreeContextValue {
  const value = useContext(DeckTreeContext);
  if (!value) {
    throw new Error("Deck tree context is not available.");
  }
  return value;
}

export function DeckTree({
  organize,
  columns,
  onColumnsChange,
}: {
  organize: boolean;
  columns: DeckColumns;
  onColumnsChange: (next: DeckColumns) => void;
}) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [ownCounts, setOwnCounts] = useState<Map<string, DeckCount>>(
    new Map(),
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [popover, setPopover] = useState<DeckPopover>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<DeckOut | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    let active = true;
    const load = () => {
      Promise.all([client.listDecks(), client.getDeckCounts()])
        .then(([deckList, countList]) => {
          if (!active) {
            return;
          }
          setDecks(deckList);
          setOwnCounts(
            new Map(
              countList.map((row) => [
                row.deck_id,
                {
                  new: row.new,
                  learn: row.learn,
                  due: row.due,
                  total: row.total,
                  mature: row.mature,
                  young: row.young,
                },
              ]),
            ),
          );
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
    const offs = [
      events.on("decks.changed", load),
      events.on("library.changed", load),
      events.on("cards.changed", load),
      events.on("review.submitted", load),
    ];
    return () => {
      active = false;
      offs.forEach((off) => off());
    };
  }, [client, events]);

  useEffect(() => {
    if (!organize) {
      setDraggingId(null);
      setDropTarget(null);
      setInsertTarget(null);
    }
  }, [organize]);

  useEffect(() => {
    if (!popover) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element).closest("[data-deck-popover]")) {
        setPopover(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopover(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [popover]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const roots = useMemo(() => buildDeckTree(decks), [decks]);
  const counts = useMemo(
    () => rollUpDeckCounts(roots, ownCounts),
    [roots, ownCounts],
  );
  const firstLevelAncestorId = useMemo(() => {
    if (selectedDeckId === null) {
      return null;
    }
    let current = deckById.get(selectedDeckId);
    let ancestor = current?.deck_id ?? null;
    while (current?.parent_id) {
      current = deckById.get(current.parent_id);
      if (!current) {
        break;
      }
      ancestor = current.deck_id;
    }
    return ancestor;
  }, [selectedDeckId, deckById]);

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

  function selectDeck(deckId: string) {
    setSelectedDeckId(deckId);
    setPopover(null);
    events.emit("deck.selected", { deckId });
  }

  function openSummary(deckId: string) {
    selectDeck(deckId);
    events.emit("deck.summaryRequested", { deckId });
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

  function dropOnRoot(event: DragEvent) {
    event.preventDefault();
    const deckId = event.dataTransfer.getData("text/plain") || draggingId;
    if (deckId) {
      void moveDeck(deckId, null);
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

  function renameDeck(deck: DeckOut) {
    setRenameTarget(deck);
    setRenameValue(deckPathLabel(deck, deckById));
    setActionError(null);
  }

  function closeRename() {
    setRenameTarget(null);
    setRenameValue("");
  }

  function submitRename() {
    if (!renameTarget) {
      return;
    }
    const name = renameValue.trim();
    if (!name) {
      closeRename();
      return;
    }
    const parts = parseDeckPath(name);
    if (!parts) {
      setActionError("Use Name::Subdeck for a nested deck path.");
      return;
    }
    const target = renameTarget;
    const leaf = parts[parts.length - 1] as string;
    if (parts.length === 1 && leaf === target.name) {
      closeRename();
      return;
    }
    setActionError(null);
    void (async () => {
      try {
        if (parts.length === 1) {
          await client.updateDeck(target.deck_id, { name: leaf });
        } else {
          // A full path re-parents the deck under the named ancestors, creating
          // any that are missing, and uses the last segment as its new name.
          const deckList = await client.listDecks();
          const { deckId: parentId } = await createDeckPath(
            client,
            parts.slice(0, -1),
            target.preset_id,
            deckList,
          );
          const byId = new Map(deckList.map((deck) => [deck.deck_id, deck]));
          let cursor: DeckOut | undefined = byId.get(parentId);
          while (cursor) {
            if (cursor.deck_id === target.deck_id) {
              throw new Error(
                "A deck cannot be moved into one of its own subdecks.",
              );
            }
            cursor =
              cursor.parent_id === null ? undefined : byId.get(cursor.parent_id);
          }
          const position = deckList.filter(
            (deck) => deck.parent_id === parentId,
          ).length;
          await client.moveDeck(target.deck_id, { parent_id: parentId, position });
          setExpanded((current) => new Set(current).add(parentId));
          await client.updateDeck(target.deck_id, { name: leaf });
        }
        closeRename();
        events.emit("decks.changed", {});
      } catch (caught: unknown) {
        setActionError(
          caught instanceof Error ? caught.message : "Could not rename the deck.",
        );
      }
    })();
  }

  function exportDeck(deck: DeckOut) {
    void client
      .exportCsv({ deckId: deck.deck_id })
      .then((csv) => {
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const safeName =
          deckPathLabel(deck, deckById).replace(/[\\/:*?"<>|]+/g, "-") ||
          "deck";
        link.href = url;
        link.download = `${safeName}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      })
      .catch((caught: unknown) =>
        setActionError(
          caught instanceof Error ? caught.message : "Could not export the deck.",
        ),
      );
  }

  function importDeck(deck: DeckOut) {
    events.emit("transfer.deckRequested", { deckId: deck.deck_id });
  }

  function deleteDeck(deck: DeckOut) {
    const path = deckPathLabel(deck, deckById);
    if (!window.confirm(`Delete "${path}"?`)) {
      return;
    }
    void client
      .deleteDeck(deck.deck_id)
      .then(() => {
        if (selectedDeckId === deck.deck_id) {
          setSelectedDeckId(null);
        }
        setActionError(null);
        events.emit("decks.changed", {});
      })
      .catch((caught: unknown) =>
        setActionError(
          caught instanceof Error ? caught.message : "Could not delete the deck.",
        ),
      );
  }

  if (status === "loading") {
    return <p className={styles.hint}>Loading decks…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  if (roots.length === 0) {
    return <p className={styles.hint}>No decks yet.</p>;
  }

  const gridTemplate = [
    "minmax(0, 1fr)",
    ...(columns.new ? ["40px"] : []),
    ...(columns.learn ? ["40px"] : []),
    ...(columns.due ? ["40px"] : []),
    "20px",
  ].join(" ");
  const contextValue: DeckTreeContextValue = {
    organize,
    columns,
    onColumnsChange,
    counts,
    expanded,
    toggle,
    selectedDeckId,
    firstLevelAncestorId,
    selectDeck,
    openSummary,
    popover,
    setPopover,
    renameDeck,
    exportDeck,
    importDeck,
    deleteDeck,
    draggingId,
    dropTarget,
    insertTarget,
    startDrag,
    endDrag: clearDrag,
    dragOverDeck,
    dragLeaveDeck: (deckId) =>
      setDropTarget((current) => (current === deckId ? null : current)),
    dropOnDeck,
    dragOverInsert,
    dragLeaveInsert: (parentId, index) =>
      setInsertTarget((current) =>
        current?.parentId === parentId && current.index === index
          ? null
          : current,
      ),
    dropOnInsert,
  };

  return (
    <DeckTreeContext.Provider value={contextValue}>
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
          className={styles.tableHeader}
          style={{ gridTemplateColumns: gridTemplate }}
          role="row"
          data-testid="deck-table-header"
        >
          <span className={styles.headerDeck}>Decks</span>
          {columns.new ? (
            <span className={styles.headerCount}>New</span>
          ) : null}
          {columns.learn ? (
            <span className={styles.headerCount}>Learn</span>
          ) : null}
          {columns.due ? <span className={styles.headerCount}>Due</span> : null}
          <span />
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
            Organize mode: drag onto a deck to nest, between lines to reorder,
            or onto Top level to move out.
          </p>
        ) : null}
        {renameTarget ? (
          <div className={styles.modalBackdrop}>
            <form
              className={styles.modal}
              role="dialog"
              aria-modal="true"
              aria-label="Rename Deck"
              onSubmit={(event) => {
                event.preventDefault();
                submitRename();
              }}
            >
              <h2 className={styles.modalTitle}>Rename Deck</h2>
              <label className={styles.modalLabel}>
                Deck name:
                <input
                  className={styles.modalInput}
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  autoFocus
                />
              </label>
              <p className={styles.hint}>
                Use Parent::Child to move the deck under a nested path; missing
                ancestors are created.
              </p>
              <div className={styles.modalActions}>
                <button type="button" onClick={closeRename}>
                  Cancel
                </button>
                <button type="submit" className={styles.modalPrimary}>
                  OK
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </DeckTreeContext.Provider>
  );
}

function InsertZone({
  parentId,
  index,
  testId,
}: {
  parentId: string | null;
  index: number;
  testId: string;
}) {
  const { insertTarget, dragOverInsert, dragLeaveInsert, dropOnInsert } =
    useDeckTree();
  const active =
    insertTarget?.parentId === parentId && insertTarget.index === index;
  return (
    <li
      className={`${styles.insertZone}${
        active ? ` ${styles.insertActive}` : ""
      }`}
      data-testid={testId}
      onDragOver={(event) => dragOverInsert(event, parentId, index)}
      onDragLeave={() => dragLeaveInsert(parentId, index)}
      onDrop={(event) => dropOnInsert(event, parentId, index)}
    />
  );
}

function DeckNode({ node, depth }: { node: DeckTreeNode; depth: number }) {
  const {
    organize,
    columns,
    counts,
    expanded,
    toggle,
    selectedDeckId,
    firstLevelAncestorId,
    selectDeck,
    openSummary,
    popover,
    setPopover,
    draggingId,
    dropTarget,
    startDrag,
    endDrag,
    dragOverDeck,
    dragLeaveDeck,
    dropOnDeck,
    dragOverInsert,
    dragLeaveInsert,
    dropOnInsert,
  } = useDeckTree();
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.deck.deck_id);
  const count = counts.get(node.deck.deck_id) ?? ZERO_COUNTS;
  const selected = selectedDeckId === node.deck.deck_id;
  const ancestor =
    !selected && firstLevelAncestorId === node.deck.deck_id;
  const dragProps = organize
    ? {
        draggable: true,
        onDragStart: (event: DragEvent) =>
          startDrag(event, node.deck.deck_id),
        onDragEnd: endDrag,
        onDragOver: (event: DragEvent) =>
          dragOverDeck(event, node.deck.deck_id),
        onDragLeave: () => dragLeaveDeck(node.deck.deck_id),
        onDrop: (event: DragEvent) => dropOnDeck(event, node.deck.deck_id),
      }
    : {};
  const rowClass = [
    styles.deckRow,
    selected ? styles.selectedRow : null,
    ancestor ? styles.ancestorRow : null,
    dropTarget === node.deck.deck_id ? styles.dropActive : null,
    draggingId === node.deck.deck_id ? styles.dragging : null,
  ]
    .filter(Boolean)
    .join(" ");
  const nameClass = [
    styles.name,
    depth === 0 ? styles.rootName : null,
  ]
    .filter(Boolean)
    .join(" ");
  const gridTemplate = [
    "minmax(0, 1fr)",
    ...(columns.new ? ["40px"] : []),
    ...(columns.learn ? ["40px"] : []),
    ...(columns.due ? ["40px"] : []),
    "20px",
  ].join(" ");
  const popoverOpen = popover?.deckId === node.deck.deck_id;

  return (
    <li>
      <div
        className={rowClass}
        style={{ gridTemplateColumns: gridTemplate }}
        data-deck-row={node.deck.deck_id}
        data-deck-name={node.deck.name}
        data-deck-depth={depth}
        {...dragProps}
      >
        <div
          className={styles.deckCell}
          style={{ paddingLeft: `${depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              className={styles.disclosure}
              aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.deck.name}`}
              aria-expanded={isOpen}
              onClick={(event) => {
                event.stopPropagation();
                toggle(node.deck.deck_id);
              }}
            >
              {isOpen ? "−" : "+"}
            </button>
          ) : (
            <span className={styles.disclosureSpacer} />
          )}
          <button
            type="button"
            className={nameClass}
            aria-current={selected ? "page" : undefined}
            draggable={organize}
            title={node.deck.name}
            onClick={(event) => {
              event.stopPropagation();
              selectDeck(node.deck.deck_id);
            }}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              openSummary(node.deck.deck_id);
            }}
          >
            {node.deck.name}
          </button>
        </div>
        {columns.new ? (
          <span
            className={`${styles.count} ${styles.countNew}`}
            data-zero={count.new === 0 ? "true" : undefined}
          >
            {count.new}
          </span>
        ) : null}
        {columns.learn ? (
          <span
            className={`${styles.count} ${styles.countLearn}`}
            data-zero={count.learn === 0 ? "true" : undefined}
          >
            {count.learn}
          </span>
        ) : null}
        {columns.due ? (
          <span
            className={`${styles.count} ${styles.countDue}`}
            data-zero={count.due === 0 ? "true" : undefined}
          >
            {count.due}
          </span>
        ) : null}
        <div className={styles.gearCell} data-deck-popover>
          <button
            type="button"
            className={`${styles.gearButton} ${
              popoverOpen ? styles.gearOpen : ""
            }`}
            aria-label={`Deck actions for ${node.deck.name}`}
            aria-haspopup="menu"
            aria-expanded={popoverOpen}
            onClick={(event) => {
              event.stopPropagation();
              setPopover(
                popoverOpen && popover?.kind === "menu"
                  ? null
                  : { deckId: node.deck.deck_id, kind: "menu" },
              );
            }}
          >
            <GearIcon />
          </button>
          {popoverOpen ? (
            popover?.kind === "options" ? (
              <DeckOptions deck={node.deck} />
            ) : (
              <DeckMenu deck={node.deck} />
            )
          ) : null}
        </div>
      </div>
      {hasChildren && isOpen ? (
        <ul className={styles.group}>
          {node.children.map((child, index) => (
            <Fragment key={child.deck.deck_id}>
              {organize ? (
                <InsertZone
                  parentId={node.deck.deck_id}
                  index={index}
                  testId={`deck-insert-before-${child.deck.deck_id}`}
                />
              ) : null}
              <DeckNode node={child} depth={depth + 1} />
            </Fragment>
          ))}
          {organize ? (
            <InsertZone
              parentId={node.deck.deck_id}
              index={node.children.length}
              testId={`deck-insert-end-${node.deck.deck_id}`}
            />
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

function DeckMenu({ deck }: { deck: DeckOut }) {
  const { events } = useServices();
  const {
    setPopover,
    renameDeck,
    exportDeck,
    importDeck,
    deleteDeck,
  } = useDeckTree();
  return (
    <div className={styles.popover} role="menu" aria-label={`Actions for ${deck.name}`}>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          renameDeck(deck);
        }}
      >
        Rename
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          events.emit("deck.optionsRequested", { deckId: deck.deck_id });
        }}
      >
        Options
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          exportDeck(deck);
        }}
      >
        Export
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          importDeck(deck);
        }}
      >
        Import
      </button>
      <button
        type="button"
        role="menuitem"
        className={`${styles.menuItem} ${styles.dangerItem}`}
        onClick={() => {
          setPopover(null);
          deleteDeck(deck);
        }}
      >
        Delete
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        disabled
        title="Reset deck is not implemented yet"
      >
        Reset deck
      </button>
    </div>
  );
}

function DeckOptions({ deck }: { deck: DeckOut }) {
  const { columns, onColumnsChange, setPopover } = useDeckTree();
  return (
    <div
      className={styles.popover}
      role="dialog"
      aria-label={`Deck options for ${deck.name}`}
    >
      <h3 className={styles.popoverHeading}>Deck options</h3>
      <p className={styles.popoverLabel}>Columns</p>
      {(["new", "learn", "due"] as const).map((key) => (
        <label key={key} className={styles.columnOption}>
          <input
            type="checkbox"
            checked={columns[key]}
            onChange={() =>
              onColumnsChange({ ...columns, [key]: !columns[key] })
            }
          />
          {key === "new" ? "New" : key === "learn" ? "Learn" : "Due"}
        </label>
      ))}
      <button
        type="button"
        className={styles.menuItem}
        onClick={() => setPopover({ deckId: deck.deck_id, kind: "menu" })}
      >
        Back
      </button>
    </div>
  );
}

function GearIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm9 4-2.1-.7a7 7 0 0 0-.6-1.5l1-1.9-2.1-2.1-1.9 1a7 7 0 0 0-1.5-.6L13 4h-2l-.7 2.1a7 7 0 0 0-1.5.6l-1.9-1-2.1 2.1 1 1.9a7 7 0 0 0-.6 1.5L3 12v2l2.1.7c.1.5.3 1 .6 1.5l-1 1.9 2.1 2.1 1.9-1c.5.3 1 .5 1.5.6L11 22h2l.7-2.1c.5-.1 1-.3 1.5-.6l1.9 1 2.1-2.1-1-1.9c.3-.5.5-1 .6-1.5L21 14v-2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
