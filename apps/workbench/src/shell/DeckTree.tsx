import type { DeckOut } from "@fsrs-cards/api-client";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import {
  loadExpandedDecks,
  reconcileExpandedDecks,
  saveExpandedDecks,
} from "./deckExpansion";
import { useServices } from "./PanelServicesContext";
import { createDeckPath, deckPathLabel, parseDeckPath } from "./deckPath";
import {
  columnHiddenByWidth,
  effectiveDeckColumns,
} from "./deckColumns";
import {
  cyclePinnedSection,
  loadDeckPins,
  PINNED_COMPACT_LIMIT,
  reconcileDeckPins,
  saveDeckPins,
  toggleDeckPin,
  visiblePinnedDeckIds,
  type DeckPins,
} from "./deckPins";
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
  /** The columns the user switched on in the ⋯ menu. */
  columns: DeckColumns;
  /** Those columns that also fit the current sidebar width. */
  effectiveColumns: DeckColumns;
  onColumnsChange: (next: DeckColumns) => void;
  counts: Map<string, DeckCount>;
  expanded: Set<string>;
  toggle: (deckId: string) => void;
  pinnedIds: Set<string>;
  togglePin: (deckId: string) => void;
  selectedDeckIds: Set<string>;
  selectedDeckId: string | null;
  firstLevelAncestorId: string | null;
  activateDeck: (deckId: string, event: ReactMouseEvent) => void;
  popover: DeckPopover;
  setPopover: (next: DeckPopover) => void;
  renameDeck: (deck: DeckOut) => void;
  exportDeck: (deck: DeckOut) => void;
  importDeck: (deck: DeckOut) => void;
  deleteDeck: (deck: DeckOut) => void;
  draggingIds: Set<string>;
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
  width,
  onColumnsChange,
}: {
  organize: boolean;
  columns: DeckColumns;
  width: number;
  onColumnsChange: (next: DeckColumns) => void;
}) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [ownCounts, setOwnCounts] = useState<Map<string, DeckCount>>(
    new Map(),
  );
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    loadExpandedDecks(),
  );
  const [pins, setPins] = useState<DeckPins>(() => loadDeckPins());
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [selectedDeckIds, setSelectedDeckIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const [popover, setPopover] = useState<DeckPopover>(null);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(new Set());
  const draggingIdsRef = useRef<Set<string>>(new Set());
  const [undoStack, setUndoStack] = useState<
    Array<Array<{ deckId: string; parentId: string | null; position: number }>>
  >([]);
  const [undoBusy, setUndoBusy] = useState(false);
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
    if (status !== "ready") {
      return;
    }
    const known = new Set(decks.map((deck) => deck.deck_id));
    setExpanded((current) => {
      const next = reconcileExpandedDecks(current, known);
      if (next !== current) {
        saveExpandedDecks(next);
      }
      return next;
    });
  }, [decks, status]);

  useEffect(() => {
    if (status !== "ready") {
      return;
    }
    const known = new Set(decks.map((deck) => deck.deck_id));
    setPins((current) => {
      const next = reconcileDeckPins(current, known);
      if (next !== current) {
        saveDeckPins(next);
      }
      return next;
    });
  }, [decks, status]);

  useEffect(() => {
    // Entering and leaving reorganize both start from a clean selection; the
    // Overview keeps whatever deck or All Decks summary was already active.
    setSelectedDeckIds(new Set());
    setSelectedDeckId(null);
    setSelectionAnchor(null);
    setPopover(null);
    draggingIdsRef.current = new Set();
    setDraggingIds(new Set());
    setDropTarget(null);
    setInsertTarget(null);
    events.emit("deck.selected", { deckId: null });
  }, [organize, events]);

  useEffect(() => {
    const reset = () => {
      if (draggingIdsRef.current.size === 0) {
        return;
      }
      draggingIdsRef.current = new Set();
      setDraggingIds(new Set());
      setDropTarget(null);
      setInsertTarget(null);
    };
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);

  useEffect(() => {
    const known = new Set(decks.map((deck) => deck.deck_id));
    setSelectedDeckIds((current) => {
      const next = new Set([...current].filter((id) => known.has(id)));
      return next.size === current.size ? current : next;
    });
    setDraggingIds((current) => {
      const next = new Set([...current].filter((id) => known.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [decks]);

  useEffect(() => {
    const known = new Set(decks.map((deck) => deck.deck_id));
    const live = [...selectedDeckIds].filter((id) => known.has(id));
    if (selectedDeckId !== null && !known.has(selectedDeckId)) {
      const primary = live[0] ?? null;
      setSelectedDeckId(primary);
      setSelectionAnchor(primary);
    }
    if (selectionAnchor !== null && !known.has(selectionAnchor)) {
      setSelectionAnchor(live[0] ?? null);
    }
  }, [decks, selectedDeckId, selectedDeckIds, selectionAnchor]);

  useEffect(() => {
    // The Decks header and the Overview's "← All Decks" shortcut both ask for
    // the whole-collection summary through this event. Clearing the highlight
    // here keeps the table in step with the window, whichever one was used.
    return events.on("overview.deckRequested", ({ deckId }) => {
      if (deckId !== null) {
        return;
      }
      setSelectedDeckIds(new Set());
      setSelectedDeckId(null);
      setSelectionAnchor(null);
      setPopover(null);
      events.emit("deck.selected", { deckId: null });
    });
  }, [events]);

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
  const effectiveColumns = useMemo(
    () => effectiveDeckColumns(columns, width),
    [columns, width],
  );
  const pinnedIds = useMemo(() => new Set(pins.deckIds), [pins.deckIds]);
  const firstLevelAncestorId = useMemo(() => {
    if (selectedDeckId === null || selectedDeckIds.size !== 1) {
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
  }, [selectedDeckId, selectedDeckIds, deckById]);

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
      saveExpandedDecks(next);
      return next;
    });
  }

  function updatePins(next: DeckPins) {
    setPins(next);
    saveDeckPins(next);
  }

  function togglePin(deckId: string) {
    updatePins(toggleDeckPin(pins, deckId));
  }

  function cyclePins() {
    updatePins({ ...pins, section: cyclePinnedSection(pins.section) });
  }

  function selectSingleDeck(deckId: string) {
    setSelectedDeckIds(new Set([deckId]));
    setSelectedDeckId(deckId);
    setSelectionAnchor(deckId);
    setPopover(null);
    events.emit("deck.selected", { deckId });
  }

  function visibleDeckIds(): string[] {
    const ids: string[] = [];
    const walk = (nodes: DeckTreeNode[]) => {
      for (const node of nodes) {
        ids.push(node.deck.deck_id);
        if (expanded.has(node.deck.deck_id)) {
          walk(node.children);
        }
      }
    };
    walk(roots);
    return ids;
  }

  function extendSelection(deckId: string) {
    const order = visibleDeckIds();
    const anchor = selectionAnchor ?? selectedDeckId ?? deckId;
    const anchorIndex = order.indexOf(anchor);
    const targetIndex = order.indexOf(deckId);
    if (anchorIndex < 0 || targetIndex < 0) {
      selectSingleDeck(deckId);
      return;
    }
    const start = Math.min(anchorIndex, targetIndex);
    const end = Math.max(anchorIndex, targetIndex);
    const next = new Set(order.slice(start, end + 1));
    setSelectedDeckIds(next);
    setSelectedDeckId(deckId);
    setSelectionAnchor(anchor);
    setPopover(null);
    events.emit("deck.selected", { deckId });
  }

  function toggleDeckSelection(deckId: string) {
    const next = new Set(selectedDeckIds);
    if (next.has(deckId)) {
      next.delete(deckId);
    } else {
      next.add(deckId);
    }
    setSelectedDeckIds(next);
    const primary = next.has(deckId)
      ? deckId
      : (next.values().next().value ?? null);
    setSelectedDeckId(primary);
    setSelectionAnchor(primary);
    setPopover(null);
    if (primary) {
      events.emit("deck.selected", { deckId: primary });
    }
  }

  function activateDeck(deckId: string, event: ReactMouseEvent) {
    if (organize) {
      if (event.shiftKey) {
        extendSelection(deckId);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        toggleDeckSelection(deckId);
        return;
      }
      // Organizing is about selection: the main window keeps the deck or
      // All Decks summary that was active before the mode was entered.
      selectSingleDeck(deckId);
      return;
    }
    selectSingleDeck(deckId);
    events.emit("overview.deckRequested", { deckId });
  }

  const DRAG_TYPE = "application/x-fsrs-decks";

  function clearDrag() {
    draggingIdsRef.current = new Set();
    setDraggingIds(new Set());
    setDropTarget(null);
    setInsertTarget(null);
  }

  function topmostDeckIds(ids: string[]): string[] {
    const selected = new Set(ids);
    return ids.filter((deckId) => {
      let parentId = deckById.get(deckId)?.parent_id ?? null;
      const seen = new Set<string>();
      while (parentId !== null && !seen.has(parentId)) {
        if (selected.has(parentId)) {
          return false;
        }
        seen.add(parentId);
        parentId = deckById.get(parentId)?.parent_id ?? null;
      }
      return true;
    });
  }

  function orderedBlock(ids: string[]): string[] {
    const order = visibleDeckIds();
    const sorted = [...ids].sort(
      (left, right) => order.indexOf(left) - order.indexOf(right),
    );
    return topmostDeckIds(sorted);
  }

  function dragBlock(deckId: string): string[] {
    const live = [...selectedDeckIds].filter((id) => deckById.has(id));
    const base = live.includes(deckId) ? live : [deckId];
    return orderedBlock(base);
  }

  function readDraggedIds(event: DragEvent): string[] {
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (value): value is string => typeof value === "string",
          );
        }
      } catch {
        // Fall through to the text payload or the current drag state.
      }
    }
    const text = event.dataTransfer.getData("text/plain");
    if (text) {
      const ids = text.split("\n").filter(Boolean);
      if (ids.length > 0) {
        return ids;
      }
    }
    return [...draggingIdsRef.current];
  }

  function startDrag(event: DragEvent, deckId: string) {
    event.dataTransfer.effectAllowed = "move";
    const ids = dragBlock(deckId);
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
    event.dataTransfer.setData("text/plain", ids.join("\n"));
    draggingIdsRef.current = new Set(ids);
    // Do not re-render the source row inside the dragstart event: some
    // webviews cancel the native drag when the draggable node changes.
    window.setTimeout(() => {
      if (draggingIdsRef.current.size === 0) {
        return;
      }
      setDraggingIds(new Set(ids));
      setMoveError(null);
    }, 0);
  }

  function canDropBlock(
    ids: string[],
    parentId: string | null,
    mode: "move" | "place",
  ): boolean {
    if (parentId !== null && ids.includes(parentId)) {
      return false;
    }
    return ids.every((deckId) => {
      const deck = deckById.get(deckId);
      if (!deck) {
        return false;
      }
      if (mode === "move" && deck.parent_id === parentId) {
        return false;
      }
      return mode === "move"
        ? canMoveDeck(deck, parentId, deckById)
        : canPlaceDeck(deck, parentId, deckById);
    });
  }

  function dragOverDeck(event: DragEvent, parentId: string) {
    if (draggingIdsRef.current.size === 0) {
      return;
    }
    const ids = [...draggingIdsRef.current];
    if (ids.includes(parentId) || !canDropBlock(ids, parentId, "move")) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget((current) => (current === parentId ? current : parentId));
    setInsertTarget(null);
  }

  function dragOverInsert(
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) {
    if (draggingIdsRef.current.size === 0) {
      return;
    }
    const ids = [...draggingIdsRef.current];
    if (!canDropBlock(ids, parentId, "place")) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(null);
    setInsertTarget((current) =>
      current?.parentId === parentId && current.index === index
        ? current
        : { parentId, index },
    );
  }

  function dropOnDeck(event: DragEvent, parentId: string) {
    event.preventDefault();
    const ids = readDraggedIds(event);
    if (ids.length > 0) {
      void moveDecks(ids, parentId);
    }
    clearDrag();
  }

  function dropOnInsert(
    event: DragEvent,
    parentId: string | null,
    index: number,
  ) {
    event.preventDefault();
    const ids = readDraggedIds(event);
    if (ids.length > 0) {
      void moveDecksToIndex(ids, parentId, index);
    }
    clearDrag();
  }

  function dragOverRoot(event: DragEvent) {
    if (draggingIdsRef.current.size === 0) {
      return;
    }
    const ids = [...draggingIdsRef.current];
    if (ids.some((deckId) => deckById.get(deckId)?.parent_id === null)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget((current) => (current === "root" ? current : "root"));
    setInsertTarget(null);
  }

  function dropOnRoot(event: DragEvent) {
    event.preventDefault();
    const ids = readDraggedIds(event);
    if (ids.length > 0) {
      void moveDecks(ids, null);
    }
    clearDrag();
  }

  async function persistBlock(
    deckIds: string[],
    parentId: string | null,
    basePosition: number,
  ) {
    const before = deckIds.map((deckId) => {
      const deck = deckById.get(deckId);
      return {
        deckId,
        parentId: deck?.parent_id ?? null,
        position: deck?.position ?? 0,
      };
    });
    try {
      for (let index = 0; index < deckIds.length; index += 1) {
        await client.moveDeck(deckIds[index] as string, {
          parent_id: parentId,
          position: basePosition + index,
        });
      }
      if (parentId !== null) {
        setExpanded((current) => new Set(current).add(parentId));
      }
      setUndoStack((current) => [...current.slice(-19), before]);
      setMoveError(null);
      events.emit("decks.changed", {});
    } catch (caught) {
      setMoveError(
        caught instanceof Error ? caught.message : "Could not move the decks.",
      );
    }
  }

  async function undoLastMove() {
    const entry = undoStack[undoStack.length - 1];
    if (!entry || undoBusy) {
      return;
    }
    setUndoBusy(true);
    setMoveError(null);
    try {
      const ordered = [...entry].sort(
        (left, right) => left.position - right.position,
      );
      for (const item of ordered) {
        await client.moveDeck(item.deckId, {
          parent_id: item.parentId,
          position: item.position,
        });
      }
      setUndoStack((current) => current.slice(0, -1));
      events.emit("decks.changed", {});
    } catch (caught) {
      setMoveError(
        caught instanceof Error ? caught.message : "Could not undo the move.",
      );
    } finally {
      setUndoBusy(false);
    }
  }

  async function moveDecks(ids: string[], parentId: string | null) {
    const block = orderedBlock(ids).filter(
      (deckId) => deckById.get(deckId)?.parent_id !== parentId,
    );
    if (block.length === 0 || !canDropBlock(block, parentId, "move")) {
      return;
    }
    const base = siblingsOf(parentId).filter(
      (candidate) => !block.includes(candidate.deck_id),
    ).length;
    await persistBlock(block, parentId, base);
  }

  async function moveDecksToIndex(
    ids: string[],
    parentId: string | null,
    displayIndex: number,
  ) {
    const block = orderedBlock(ids);
    if (block.length === 0 || !canDropBlock(block, parentId, "place")) {
      return;
    }
    const siblings = siblingsOf(parentId);
    const base = siblings
      .slice(0, displayIndex)
      .filter((candidate) => !block.includes(candidate.deck_id)).length;
    await persistBlock(block, parentId, base);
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
    events.emit("transfer.exportRequested", {
      format: "json",
      scopeKind: "deck",
      deckId: deck.deck_id,
    });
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
        if (selectedDeckIds.has(deck.deck_id)) {
          const next = new Set(selectedDeckIds);
          next.delete(deck.deck_id);
          setSelectedDeckIds(next);
          const primary = next.values().next().value ?? null;
          setSelectedDeckId(primary);
          setSelectionAnchor(primary);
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
    ...(effectiveColumns.new ? ["40px"] : []),
    ...(effectiveColumns.learn ? ["40px"] : []),
    ...(effectiveColumns.due ? ["40px"] : []),
    "20px",
  ].join(" ");
  const contextValue: DeckTreeContextValue = {
    organize,
    columns,
    effectiveColumns,
    onColumnsChange,
    counts,
    expanded,
    toggle,
    pinnedIds,
    togglePin,
    selectedDeckIds,
    selectedDeckId,
    firstLevelAncestorId,
    activateDeck,
    popover,
    setPopover,
    renameDeck,
    exportDeck,
    importDeck,
    deleteDeck,
    draggingIds,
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

  // A pinned deck can be missing for one render before the reconcile effect
  // prunes it, so rows resolve through the current deck map.
  const pinnedRows = visiblePinnedDeckIds(pins)
    .map((deckId) => deckById.get(deckId))
    .filter((deck): deck is DeckOut => deck !== undefined);
  const pinnedSectionLabel =
    pins.section === "collapsed"
      ? "Show pinned decks"
      : pins.section === "compact"
        ? "Show all pinned decks"
        : "Collapse pinned decks";

  return (
    <DeckTreeContext.Provider value={contextValue}>
      <div className={styles.treeWrap}>
        {organize ? (
          <div className={styles.organizeRow}>
            <div
              className={`${styles.rootDrop} ${
                dropTarget === "root" ? styles.dropActive : ""
              }`}
              data-testid="deck-root-drop"
              onDragOver={dragOverRoot}
              onDragLeave={() =>
                setDropTarget((current) =>
                  current === "root" ? null : current,
                )
              }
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
              disabled={undoStack.length === 0 || undoBusy}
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
        {organize ? null : (
          <section
            className={styles.pinnedSection}
            aria-label="Pinned decks"
            data-testid="pinned-decks"
          >
            <button
              type="button"
              className={styles.pinnedTitle}
              aria-expanded={pins.section !== "collapsed"}
              title={pinnedSectionLabel}
              data-testid="pinned-decks-toggle"
              onClick={cyclePins}
            >
              <span className={styles.pinnedCaret} aria-hidden="true">
                {pins.section === "collapsed" ? "▸" : "▾"}
              </span>
              Pinned Decks
            </button>
            {pins.deckIds.length === 0 ? (
              <p className={styles.pinnedHint}>
                Pin a deck from its ⋯ menu to keep it here.
              </p>
            ) : (
              <>
                {pinnedRows.length > 0 ? (
                  <ul className={styles.pinnedList}>
                    {pinnedRows.map((deck) => {
                      const count = counts.get(deck.deck_id) ?? ZERO_COUNTS;
                      const path = deckPathLabel(deck, deckById);
                      return (
                        <li key={deck.deck_id}>
                          <div
                            className={`${styles.deckRow} ${
                              selectedDeckIds.has(deck.deck_id)
                                ? styles.selectedRow
                                : ""
                            }`}
                            style={{ gridTemplateColumns: gridTemplate }}
                            data-pinned-deck={deck.deck_id}
                            onClick={(event) => {
                              if ((event.target as Element).closest("button")) {
                                return;
                              }
                              activateDeck(deck.deck_id, event);
                            }}
                          >
                            <div className={styles.deckCell}>
                              <span className={styles.disclosureSpacer} />
                              <button
                                type="button"
                                className={styles.name}
                                title={path}
                                onClick={(event) =>
                                  activateDeck(deck.deck_id, event)
                                }
                              >
                                {deck.name}
                              </button>
                            </div>
                            {effectiveColumns.new ? (
                              <span
                                className={`${styles.count} ${styles.countNew}`}
                                data-zero={count.new === 0 ? "true" : undefined}
                              >
                                {count.new}
                              </span>
                            ) : null}
                            {effectiveColumns.learn ? (
                              <span
                                className={`${styles.count} ${styles.countLearn}`}
                                data-zero={
                                  count.learn === 0 ? "true" : undefined
                                }
                              >
                                {count.learn}
                              </span>
                            ) : null}
                            {effectiveColumns.due ? (
                              <span
                                className={`${styles.count} ${styles.countDue}`}
                                data-zero={count.due === 0 ? "true" : undefined}
                              >
                                {count.due}
                              </span>
                            ) : null}
                            <div className={styles.gearCell}>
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
                  </ul>
                ) : null}
                {pins.section === "compact" &&
                pins.deckIds.length > PINNED_COMPACT_LIMIT ? (
                  <button
                    type="button"
                    className={styles.morePins}
                    data-testid="pinned-decks-more"
                    onClick={() => updatePins({ ...pins, section: "full" })}
                  >
                    more…
                  </button>
                ) : null}
              </>
            )}
          </section>
        )}
        <div
          className={styles.tableHeader}
          style={{ gridTemplateColumns: gridTemplate }}
          role="row"
          data-testid="deck-table-header"
        >
          <button
            type="button"
            className={styles.headerDeck}
            data-active={selectedDeckIds.size === 0 ? "true" : undefined}
            aria-pressed={selectedDeckIds.size === 0}
            title="Show all decks"
            data-testid="deck-all"
            onClick={() =>
              events.emit("overview.deckRequested", { deckId: null })
            }
          >
            Decks
          </button>
          {effectiveColumns.new ? (
            <span className={styles.headerCount}>New</span>
          ) : null}
          {effectiveColumns.learn ? (
            <span className={styles.headerCount}>Learn</span>
          ) : null}
          {effectiveColumns.due ? (
            <span className={styles.headerCount}>Due</span>
          ) : null}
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
            Organize mode: double-click a deck to grab it, drag onto a deck to
            nest, between lines to reorder, or onto Top level to move out.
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
    effectiveColumns,
    counts,
    expanded,
    toggle,
    selectedDeckIds,
    selectedDeckId,
    firstLevelAncestorId,
    activateDeck,
    popover,
    setPopover,
    draggingIds,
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
  const selected = selectedDeckIds.has(node.deck.deck_id);
  const ancestor =
    selectedDeckIds.size === 1 &&
    !selected &&
    firstLevelAncestorId === node.deck.deck_id;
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
    draggingIds.has(node.deck.deck_id) ? styles.dragging : null,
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
    ...(effectiveColumns.new ? ["40px"] : []),
    ...(effectiveColumns.learn ? ["40px"] : []),
    ...(effectiveColumns.due ? ["40px"] : []),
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
        data-selected={selected ? "true" : undefined}
        onClick={(event) => {
          if ((event.target as Element).closest("button")) {
            return;
          }
          activateDeck(node.deck.deck_id, event);
        }}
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
            title={node.deck.name}
            onClick={(event) => {
              event.stopPropagation();
              activateDeck(node.deck.deck_id, event);
            }}
          >
            {node.deck.name}
          </button>
          {organize ? (
            <button
              type="button"
              className={styles.dragGrip}
              draggable
              aria-label={`Drag ${node.deck.name}`}
              title="Drag to reorganize"
              onClick={(event) => event.stopPropagation()}
              onDragStart={(event) => {
                event.stopPropagation();
                startDrag(event, node.deck.deck_id);
              }}
              onDragEnd={(event) => {
                event.stopPropagation();
                endDrag();
              }}
            >
              ⠿
            </button>
          ) : null}
        </div>
        {effectiveColumns.new ? (
          <span
            className={`${styles.count} ${styles.countNew}`}
            data-zero={count.new === 0 ? "true" : undefined}
          >
            {count.new}
          </span>
        ) : null}
        {effectiveColumns.learn ? (
          <span
            className={`${styles.count} ${styles.countLearn}`}
            data-zero={count.learn === 0 ? "true" : undefined}
          >
            {count.learn}
          </span>
        ) : null}
        {effectiveColumns.due ? (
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
    pinnedIds,
    togglePin,
    renameDeck,
    exportDeck,
    importDeck,
    deleteDeck,
  } = useDeckTree();
  const pinned = pinnedIds.has(deck.deck_id);
  return (
    <div className={styles.popover} role="menu" aria-label={`Actions for ${deck.name}`}>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          togglePin(deck.deck_id);
        }}
      >
        {pinned ? "Unpin deck" : "Pin deck"}
      </button>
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
  const { columns, effectiveColumns, onColumnsChange, setPopover } =
    useDeckTree();
  const suppressed = (["new", "learn", "due"] as const).some((key) =>
    columnHiddenByWidth(columns, effectiveColumns, key),
  );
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
          {columnHiddenByWidth(columns, effectiveColumns, key) ? (
            <span className={styles.columnNote}>(hidden)</span>
          ) : null}
        </label>
      ))}
      {suppressed ? (
        <p className={styles.columnHint}>
          Hidden while the sidebar is narrow. Columns reappear as it widens.
        </p>
      ) : null}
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

function UndoIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M9 7H14a5 5 0 0 1 0 10h-4m-1-10 3-3m-3 3 3 3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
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

function PinIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z" />
      <path d="M12 14v6" />
    </svg>
  );
}