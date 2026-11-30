import type {
  CardBulkFlagOut,
  CardFlagBulkUpdate,
  CardFlagRestore,
  NoteBulkDeckOut,
  NoteBulkTagsOut,
  NoteDeckBulkUpdate,
  NoteDeckRestore,
  NoteTagsBulkUpdate,
  NoteTagsRemove,
} from "@fsrs-cards/api-client";

import { chunkBulk } from "./cardDrag";

/**
 * The Browse panel's in-memory undo/redo history for drag drops.
 *
 * A recorded action carries the server's previous state, so undo can issue one
 * atomic inverse command. Redo reissues the forward command over the items that
 * changed and returns a fresh action built from that response. Nothing is
 * persisted: replacing the panel or reloading the window clears the history.
 */

type FlagChange = CardBulkFlagOut["changes"][number];
type DeckChange = NoteBulkDeckOut["changes"][number];
type TagChange = NoteBulkTagsOut["changes"][number];

export interface FlagDragAction {
  kind: "flag";
  label: string;
  /** The flag written by the forward action. */
  flag: number;
  /** The flag's display name, for labels after a redo. */
  flagLabel: string;
  changes: FlagChange[];
}

export interface DeckDragAction {
  kind: "deck";
  label: string;
  deckId: string;
  deckPath: string;
  changes: DeckChange[];
}

export interface TagDragAction {
  kind: "tag";
  label: string;
  /** The tags the forward action requested. */
  tags: string[];
  changes: TagChange[];
}

export type DragAction = FlagDragAction | DeckDragAction | TagDragAction;

export interface DragHistory {
  undo: DragAction[];
  redo: DragAction[];
}

export const MAX_DRAG_HISTORY = 50;

export const EMPTY_DRAG_HISTORY: DragHistory = { undo: [], redo: [] };

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Null when the server changed nothing, so no-op drops never enter history. */
export function flagActionFrom(
  flag: number,
  flagLabel: string,
  changes: readonly FlagChange[],
): FlagDragAction | null {
  if (changes.length === 0) {
    return null;
  }
  const label =
    flag === 0
      ? `Clear the flag on ${plural(changes.length, "card")}`
      : `Set the ${flagLabel} flag on ${plural(changes.length, "card")}`;
  return { kind: "flag", label, flag, flagLabel, changes: [...changes] };
}

export function deckActionFrom(
  deckId: string,
  deckPath: string,
  changes: readonly DeckChange[],
): DeckDragAction | null {
  if (changes.length === 0) {
    return null;
  }
  return {
    kind: "deck",
    label: `Move ${plural(changes.length, "note")} to ${deckPath}`,
    deckId,
    deckPath,
    changes: [...changes],
  };
}

export function tagActionFrom(
  tags: readonly string[],
  changes: readonly TagChange[],
): TagDragAction | null {
  if (changes.length === 0) {
    return null;
  }
  const label =
    tags.length === 1
      ? `Add “${tags[0]}” to ${plural(changes.length, "note")}`
      : `Add ${plural(tags.length, "tag")} to ${plural(
          changes.length,
          "note",
        )}`;
  return { kind: "tag", label, tags: [...tags], changes: [...changes] };
}

/** The single atomic request that reverses an action. */
export type InverseRequest =
  | { kind: "flag"; body: CardFlagRestore }
  | { kind: "deck"; body: NoteDeckRestore }
  | { kind: "tag"; body: NoteTagsRemove };

/** The original command, narrowed to the items the action changed. */
export type ForwardRequest =
  | { kind: "flag"; body: CardFlagBulkUpdate }
  | { kind: "deck"; body: NoteDeckBulkUpdate }
  | { kind: "tag"; body: NoteTagsBulkUpdate };

export function inverseRequest(action: DragAction): InverseRequest {
  switch (action.kind) {
    case "flag":
      return {
        kind: "flag",
        body: {
          items: action.changes.map((change) => ({
            card_id: change.card_id,
            flag: change.previous_flag,
          })),
        },
      };
    case "deck":
      return {
        kind: "deck",
        body: {
          items: action.changes.map((change) => ({
            note_id: change.note_id,
            deck_id: change.previous_deck_id,
          })),
        },
      };
    case "tag":
      return {
        kind: "tag",
        body: {
          items: action.changes.map((change) => ({
            note_id: change.note_id,
            tags: change.added,
          })),
        },
      };
  }
}

export function forwardRequest(action: DragAction): ForwardRequest {
  switch (action.kind) {
    case "flag":
      return {
        kind: "flag",
        body: {
          card_ids: action.changes.map((change) => change.card_id),
          flag: action.flag,
        },
      };
    case "deck":
      return {
        kind: "deck",
        body: {
          note_ids: action.changes.map((change) => change.note_id),
          deck_id: action.deckId,
        },
      };
    case "tag":
      return {
        kind: "tag",
        body: {
          note_ids: [
            ...new Set(action.changes.map((change) => change.note_id)),
          ],
          tags: action.tags,
        },
      };
  }
}

/**
 * A whole-match drag can record more changes than one bulk request accepts, so
 * undo and redo split by the API's id cap and issue one request per part.
 */
export function inverseRequests(action: DragAction): InverseRequest[] {
  switch (action.kind) {
    case "flag":
      return chunkBulk(action.changes).map((changes) =>
        inverseRequest({ ...action, changes }),
      );
    case "deck":
      return chunkBulk(action.changes).map((changes) =>
        inverseRequest({ ...action, changes }),
      );
    case "tag":
      return chunkBulk(action.changes).map((changes) =>
        inverseRequest({ ...action, changes }),
      );
  }
}

export function forwardRequests(action: DragAction): ForwardRequest[] {
  switch (action.kind) {
    case "flag":
      return chunkBulk(action.changes).map((changes) =>
        forwardRequest({ ...action, changes }),
      );
    case "deck":
      return chunkBulk(action.changes).map((changes) =>
        forwardRequest({ ...action, changes }),
      );
    case "tag":
      return chunkBulk(action.changes).map((changes) =>
        forwardRequest({ ...action, changes }),
      );
  }
}

function capped(actions: DragAction[]): DragAction[] {
  return actions.length > MAX_DRAG_HISTORY
    ? actions.slice(actions.length - MAX_DRAG_HISTORY)
    : actions;
}

/** A new forward action clears redo, like an editor's history. */
export function recordDragAction(
  history: DragHistory,
  action: DragAction,
): DragHistory {
  return { undo: capped([...history.undo, action]), redo: [] };
}

export function peekUndo(history: DragHistory): DragAction | null {
  return history.undo.length === 0
    ? null
    : (history.undo[history.undo.length - 1] ?? null);
}

export function peekRedo(history: DragHistory): DragAction | null {
  return history.redo.length === 0
    ? null
    : (history.redo[history.redo.length - 1] ?? null);
}

/** After a successful undo: the acting entry moves to the redo stack. */
export function commitUndo(
  history: DragHistory,
  action: DragAction,
): DragHistory {
  return {
    undo: history.undo.slice(0, -1),
    redo: capped([...history.redo, action]),
  };
}

/**
 * After a successful redo: the redo entry is consumed and the refreshed action
 * (built from the redo response) becomes the newest undo entry.
 */
export function commitRedo(
  history: DragHistory,
  action: DragAction | null,
): DragHistory {
  return {
    undo: action === null ? history.undo : capped([...history.undo, action]),
    redo: history.redo.slice(0, -1),
  };
}

/** Drop a permanently stale entry (its card/note/deck no longer exists). */
export function discardUndo(history: DragHistory): DragHistory {
  return { undo: history.undo.slice(0, -1), redo: history.redo };
}

export function discardRedo(history: DragHistory): DragHistory {
  return { undo: history.undo, redo: history.redo.slice(0, -1) };
}

export function clearDragHistory(): DragHistory {
  return { undo: [], redo: [] };
}
