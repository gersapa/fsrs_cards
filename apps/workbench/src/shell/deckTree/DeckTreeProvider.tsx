import type { DeckOut } from "@fsrs-cards/api-client";
import { createPortal } from "react-dom";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import {
  loadExpandedDecks,
  reconcileExpandedDecks,
  saveExpandedDecks,
} from "../deckExpansion";
import {
  getOverviewScope,
  reconcileOverviewScope,
  resetOverviewScope,
} from "../overviewScope";
import { usePlatform, useServices } from "../PanelServicesContext";
import { helpUrl } from "../help";
import { createDeckPath, deckPathLabel, parseDeckPath } from "../deckPath";
import { deckSearch } from "../searchSyntax";
import { deckGridTemplate, effectiveDeckColumns } from "../deckColumns";
import {
  loadDeckPins,
  reconcileDeckPins,
  saveDeckPins,
  toggleDeckPin,
  type DeckPins,
} from "../deckPins";
import {
  buildDeckTree,
  canMoveDeck,
  canPlaceDeck,
  rollUpDeckCounts,
  type DeckCount,
  type DeckTreeNode,
} from "../deckTreeBuilder";
import type { DeckColumns } from "../layout/schema";
import styles from "../DeckTree.module.css";
import {
  getDragState,
  resetDragState,
  setDragState,
  useDragFlag,
} from "./deckDragStore";

interface DeckPoint {
  x: number;
  y: number;
}

type DeckPopover = { deckId: string; point: DeckPoint } | null;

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
  status: "loading" | "ready" | "error";
  error: string | null;
  actionError: string | null;
  moveError: string | null;
  /** The columns the user switched on in the ⋯ menu. */
  columns: DeckColumns;
  /** Those columns that also fit the current sidebar width. */
  effectiveColumns: DeckColumns;
  onColumnsChange: (next: DeckColumns) => void;
  counts: Map<string, DeckCount>;
  roots: DeckTreeNode[];
  deckById: Map<string, DeckOut>;
  pinnedRows: DeckOut[];
  gridTemplate: string;
  expanded: Set<string>;
  toggle: (deckId: string) => void;
  pinnedIds: Set<string>;
  togglePin: (deckId: string) => void;
  canUndoPin: boolean;
  canRedoPin: boolean;
  undoPin: () => void;
  redoPin: () => void;
  selectedDeckIds: Set<string>;
  selectedDeckId: string | null;
  firstLevelAncestorId: string | null;
  activateDeck: (deckId: string, event: ReactMouseEvent) => void;
  popover: DeckPopover;
  setPopover: (next: DeckPopover) => void;
  openPopover: (deckId: string, point: DeckPoint) => void;
  renameDeck: (deck: DeckOut) => void;
  exportDeck: (deck: DeckOut) => void;
  importDeck: (deck: DeckOut) => void;
  deleteDeck: (deck: DeckOut) => void;
  canUndo: boolean;
  undoBusy: boolean;
  undoLastMove: () => void;
  dragOverRoot: (event: DragEvent) => void;
  dropOnRoot: (event: DragEvent) => void;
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

export const DeckTreeContext = createContext<DeckTreeContextValue | null>(null);

export function useDeckTree(): DeckTreeContextValue {
  const value = useContext(DeckTreeContext);
  if (!value) {
    throw new Error("Deck tree context is not available.");
  }
  return value;
}

export function DeckTreeProvider({
  organize,
  columns,
  width,
  onColumnsChange,
  children,
}: {
  organize: boolean;
  columns: DeckColumns;
  width: number;
  onColumnsChange: (next: DeckColumns) => void;
  children: ReactNode;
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
  const [pinUndoStack, setPinUndoStack] = useState<DeckPins[]>([]);
  const [pinRedoStack, setPinRedoStack] = useState<DeckPins[]>([]);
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
  const draggingIdsRef = useRef<Set<string>>(new Set());
  const [undoStack, setUndoStack] = useState<
    Array<Array<{ deckId: string; parentId: string | null; position: number }>>
  >([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<DeckOut | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    let active = true;
    const applyCounts = (countList: Awaited<ReturnType<typeof client.getDeckCounts>>) => {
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
    };
    const fail = (caught: unknown) => {
      if (!active) {
        return;
      }
      setStatus("error");
      setError(
        caught instanceof Error ? caught.message : "Could not load decks.",
      );
    };
    const load = () => {
      Promise.all([client.listDecks(), client.getDeckCounts()])
        .then(([deckList, countList]) => {
          if (!active) {
            return;
          }
          setDecks(deckList);
          applyCounts(countList);
          setStatus("ready");
          setError(null);
        })
        .catch(fail);
    };
    // A review or a card edit cannot change the deck list, only its counts.
    const loadCounts = () => {
      client
        .getDeckCounts()
        .then((countList) => {
          if (!active) {
            return;
          }
          applyCounts(countList);
          setError(null);
        })
        .catch(fail);
    };
    load();
    const offs = [
      events.on("decks.changed", load),
      events.on("library.changed", load),
      events.on("cards.changed", loadCounts),
      events.on("review.submitted", loadCounts),
      events.on("review.undone", loadCounts),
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
    resetDragState();
    events.emit("deck.selected", { deckId: null });
  }, [organize, events]);

  useEffect(() => {
    // The drag state now lives outside this component, so a mount must not
    // inherit a drag left behind by an unmounted tree.
    resetDragState();
    const reset = () => {
      if (draggingIdsRef.current.size === 0) {
        return;
      }
      draggingIdsRef.current = new Set();
      resetDragState();
    };
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
      resetDragState();
    };
  }, []);

  useEffect(() => {
    const known = new Set(decks.map((deck) => deck.deck_id));
    setSelectedDeckIds((current) => {
      const next = new Set([...current].filter((id) => known.has(id)));
      return next.size === current.size ? current : next;
    });
    const currentDragging = getDragState().draggingIds;
    const nextDragging = new Set(
      [...currentDragging].filter((id) => known.has(id)),
    );
    if (nextDragging.size !== currentDragging.size) {
      setDragState({ draggingIds: nextDragging });
    }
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
    if (status !== "ready") {
      return;
    }
    // A deck that vanishes from the live list (deleted, or dropped by a
    // library change) must not stay the Overview scope: its next refresh
    // would fail with "Deck not found".
    reconcileOverviewScope(decks.map((deck) => deck.deck_id));
  }, [decks, status]);

  useEffect(() => {
    // The All decks action and the Overview's "← All Decks" shortcut both ask for
    // the whole-collection summary through this event. Clearing the highlight
    // here keeps the table in step with the window, whichever one was used.
    return events.on("overview.scopeRequested", ({ deckId }) => {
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
    setPinUndoStack((stack) => [...stack.slice(-49), pins]);
    setPinRedoStack([]);
    updatePins(toggleDeckPin(pins, deckId));
  }

  function undoPin() {
    const previous = pinUndoStack[pinUndoStack.length - 1];
    if (!previous) {
      return;
    }
    setPinUndoStack((stack) => stack.slice(0, -1));
    setPinRedoStack((stack) => [...stack.slice(-49), pins]);
    updatePins(previous);
  }

  function redoPin() {
    const next = pinRedoStack[pinRedoStack.length - 1];
    if (!next) {
      return;
    }
    setPinRedoStack((stack) => stack.slice(0, -1));
    setPinUndoStack((stack) => [...stack.slice(-49), pins]);
    updatePins(next);
  }

  function openPopover(deckId: string, point: DeckPoint) {
    setPopover({ deckId, point });
  }

  function selectSingleDeck(deckId: string) {    setSelectedDeckIds(new Set([deckId]));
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
    events.emit("overview.scopeRequested", {
      deckId,
      query: "",
      label: null,
    });
  }

  const DRAG_TYPE = "application/x-fsrs-decks";

  function clearDrag() {
    draggingIdsRef.current = new Set();
    resetDragState();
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
      setDragState({ draggingIds: new Set(ids) });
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
    if (getDragState().dropTarget !== parentId) {
      setDragState({ dropTarget: parentId, insertTarget: null });
    }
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
    const current = getDragState().insertTarget;
    if (current?.parentId !== parentId || current.index !== index) {
      setDragState({ dropTarget: null, insertTarget: { parentId, index } });
    }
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
    if (getDragState().dropTarget !== "root") {
      setDragState({ dropTarget: "root", insertTarget: null });
    }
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
      format: "fszd",
      scope: {
        kind: "deck",
        deck_id: deck.deck_id,
        include_subdecks: true,
      },
    });
  }

  function importDeck(deck: DeckOut) {
    events.emit("transfer.importRequested", { deckId: deck.deck_id });
  }

  function deleteDeck(deck: DeckOut) {
    const path = deckPathLabel(deck, deckById);
    if (!window.confirm(`Delete "${path}"?`)) {
      return;
    }
    void client
      .deleteDeck(deck.deck_id)
      .then(() => {
        // Reset before `decks.changed` fires so the Overview's refresh does not
        // request the deck that was just deleted.
        if (getOverviewScope().deckId === deck.deck_id) {
          resetOverviewScope();
        }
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

  const gridTemplate = deckGridTemplate(effectiveColumns);

  // A pinned deck can be missing for one render before the reconcile effect
  // prunes it, so rows resolve through the current deck map.
  const pinnedRows = pins.deckIds
    .map((deckId) => deckById.get(deckId))
    .filter((deck): deck is DeckOut => deck !== undefined);

  const contextValue: DeckTreeContextValue = {    organize,
    status,
    error,
    actionError,
    moveError,
    columns,
    effectiveColumns,
    onColumnsChange,
    counts,
    roots,
    deckById,
    pinnedRows,
    gridTemplate,
    expanded,
    toggle,
    pinnedIds,
    togglePin,
    canUndoPin: pinUndoStack.length > 0,
    canRedoPin: pinRedoStack.length > 0,
    undoPin,
    redoPin,
    selectedDeckIds,
    selectedDeckId,
    firstLevelAncestorId,
    activateDeck,
    popover,
    setPopover,
    openPopover,
    renameDeck,
    exportDeck,
    importDeck,
    deleteDeck,
    canUndo: undoStack.length > 0 && !undoBusy,
    undoBusy,
    undoLastMove,
    dragOverRoot,
    dropOnRoot,
    startDrag,
    endDrag: clearDrag,
    dragOverDeck,
    dragLeaveDeck: (deckId) => {
      if (getDragState().dropTarget === deckId) {
        setDragState({ dropTarget: null });
      }
    },
    dropOnDeck,
    dragOverInsert,
    dragLeaveInsert: (parentId, index) => {
      const current = getDragState().insertTarget;
      if (current?.parentId === parentId && current.index === index) {
        setDragState({ insertTarget: null });
      }
    },
    dropOnInsert,
  };

  const popoverDeck = popover ? deckById.get(popover.deckId) : null;

  return (
    <DeckTreeContext.Provider value={contextValue}>
      {children}
      {popover && popoverDeck ? (
        <DeckPopover
          deck={popoverDeck}
          point={popover.point}
          onClose={() => setPopover(null)}
        />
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
    </DeckTreeContext.Provider>
  );
}

function DeckPopover({
  deck,
  point,
  onClose,
}: {
  deck: DeckOut;
  point: DeckPoint;
  onClose: () => void;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const openedAtRef = useRef(Date.now());
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );

  useEffect(() => {
    openedAtRef.current = Date.now();
  }, [deck.deck_id, point.x, point.y]);

  useLayoutEffect(() => {
    const place = () => {
      const width = 180;
      const margin = 8;
      const height = layerRef.current?.offsetHeight ?? 260;
      const left = Math.min(
        Math.max(margin, point.x),
        Math.max(margin, window.innerWidth - width - margin),
      );
      const top = Math.min(
        Math.max(margin, point.y),
        Math.max(margin, window.innerHeight - height - margin),
      );
      setPosition({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [point.x, point.y]);

  useEffect(() => {
    const first = layerRef.current?.querySelector<HTMLElement>("button");
    first?.focus({ preventScroll: true });
    const onScroll = (event: Event) => {
      // A click that scrolls the row into view can deliver its scroll event
      // just after the popover opens; ignore that initial settle.
      if (Date.now() - openedAtRef.current < 300) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest("[data-deck-popover]")
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [onClose]);

  return createPortal(
    <div
      ref={layerRef}
      className={styles.popoverLayer}
      data-deck-popover
      style={
        position
          ? { top: position.top, left: position.left }
          : { visibility: "hidden" }
      }
    >
      <DeckMenu deck={deck} />
    </div>,
    document.body,
  );
}

export function InsertZone({
  parentId,
  index,
  testId,
}: {
  parentId: string | null;
  index: number;
  testId: string;
}) {
  const { dragOverInsert, dragLeaveInsert, dropOnInsert } = useDeckTree();
  const active = useDragFlag(
    (drag) =>
      drag.insertTarget?.parentId === parentId &&
      drag.insertTarget.index === index,
  );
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

export function DeckNode({ node, depth }: { node: DeckTreeNode; depth: number }) {
  const {
    organize,
    effectiveColumns,
    gridTemplate,
    counts,
    expanded,
    toggle,
    selectedDeckIds,
    selectedDeckId,
    firstLevelAncestorId,
    activateDeck,
    openPopover,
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
  const isDragging = useDragFlag((drag) =>
    drag.draggingIds.has(node.deck.deck_id),
  );
  const isDropTarget = useDragFlag(
    (drag) => drag.dropTarget === node.deck.deck_id,
  );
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
    isDropTarget ? styles.dropActive : null,
    isDragging ? styles.dragging : null,
  ]
    .filter(Boolean)
    .join(" ");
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
        onContextMenu={(event) => {
          event.preventDefault();
          openPopover(node.deck.deck_id, {
            x: event.clientX,
            y: event.clientY,
          });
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
            className={styles.name}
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
  const platform = usePlatform();
  const {
    deckById,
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
          events.emit("browse.searchRequested", {
            query: deckSearch(deckPathLabel(deck, deckById)),
          });
        }}
      >
        Open in Browser
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          events.emit("deck.summaryRequested", { deckId: deck.deck_id });
        }}
      >
        Open deck summary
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
      <div className={styles.menuSeparator} />
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          setPopover(null);
          void platform.openExternal(helpUrl("decks"));
        }}
      >
        Help
      </button>
    </div>
  );
}
