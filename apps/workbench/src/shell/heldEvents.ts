/**
 * Refresh-event hold for the Quick Add overlay.
 *
 * Quick Add is modal, so panels underneath must not reload while it is open:
 * a Review reload would reset the card's side, and a Browse reload could move
 * the table. Saves made in the window buffer the three refresh events and
 * release them when it closes; note ids stay distinct, while the card and
 * media refreshes are coalesced. Everything else (status hints, media/note
 * errors) passes through immediately.
 */

import type {
  WorkbenchEventBus,
  WorkbenchEventEmitter,
  WorkbenchEventMap,
} from "./events";

export class HeldEventBus implements WorkbenchEventEmitter {
  private readonly inner: WorkbenchEventBus;
  private holding = false;
  private noteIds = new Set<string>();
  private cardsChanged = false;
  private mediaIds = new Set<string>();
  private mediaDeleted = false;

  constructor(inner: WorkbenchEventBus) {
    this.inner = inner;
  }

  /** Start buffering refresh events; any earlier buffer is discarded. */
  hold(): void {
    this.holding = true;
    this.noteIds = new Set();
    this.cardsChanged = false;
    this.mediaIds = new Set();
    this.mediaDeleted = false;
  }

  /** Stop buffering and publish the coalesced refresh. */
  release(): void {
    if (!this.holding) {
      return;
    }
    this.holding = false;
    const noteIds = [...this.noteIds];
    const cardsChanged = this.cardsChanged;
    const mediaIds = [...this.mediaIds];
    const mediaDeleted = this.mediaDeleted;
    this.noteIds = new Set();
    this.cardsChanged = false;
    this.mediaIds = new Set();
    this.mediaDeleted = false;

    // Every saved note keeps its id for the semantic index; the card and media
    // refreshes are coalesced because consumers reload those as a set.
    for (const noteId of noteIds) {
      this.inner.emit("note.saved", { noteId });
    }
    if (mediaIds.length > 0) {
      this.inner.emit("media.changed", { mediaIds, deleted: mediaDeleted });
    }
    if (cardsChanged) {
      this.inner.emit("cards.changed", { source: "capture" });
    }
  }

  emit<K extends keyof WorkbenchEventMap>(
    name: K,
    payload: WorkbenchEventMap[K],
  ): void {
    if (!this.holding) {
      this.inner.emit(name, payload);
      return;
    }
    if (name === "note.saved") {
      this.noteIds.add((payload as WorkbenchEventMap["note.saved"]).noteId);
      return;
    }
    if (name === "cards.changed") {
      this.cardsChanged = true;
      return;
    }
    if (name === "media.changed") {
      const media = payload as WorkbenchEventMap["media.changed"];
      for (const id of media.mediaIds) {
        this.mediaIds.add(id);
      }
      this.mediaDeleted = this.mediaDeleted || media.deleted;
      return;
    }
    this.inner.emit(name, payload);
  }
}
