import { useSyncExternalStore } from "react";

/**
 * Drag state lives outside React so hovering a drop target does not re-render
 * the provider and, through its context value, every visible deck row. Rows and
 * insert zones subscribe to just the boolean they style.
 */
export type DropTarget = string | "root" | null;

export interface InsertTarget {
  parentId: string | null;
  index: number;
}

export interface DeckDragState {
  draggingIds: Set<string>;
  dropTarget: DropTarget;
  insertTarget: InsertTarget | null;
}

const EMPTY_DRAG_STATE: DeckDragState = {
  draggingIds: new Set(),
  dropTarget: null,
  insertTarget: null,
};

let state: DeckDragState = EMPTY_DRAG_STATE;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getDragState(): DeckDragState {
  return state;
}

export function setDragState(patch: Partial<DeckDragState>): void {
  state = { ...state, ...patch };
  notify();
}

export function resetDragState(): void {
  if (
    state.draggingIds.size === 0 &&
    state.dropTarget === null &&
    state.insertTarget === null
  ) {
    return;
  }
  state = { ...EMPTY_DRAG_STATE, draggingIds: new Set() };
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe to one boolean slice of the drag state. */
export function useDragFlag(select: (drag: DeckDragState) => boolean): boolean {
  return useSyncExternalStore(
    subscribe,
    () => select(state),
    () => false,
  );
}
