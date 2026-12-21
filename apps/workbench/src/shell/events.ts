import type { AdHocReviewRequest } from "./adHocReview";
import type { AssistantOpenRequest } from "./assistantContext";
import type { BrowseNotesIntent } from "./browseNotesIntent";
import type { BrowseSearchIntent } from "./browseSearchIntent";
import type { GuestBatchMode } from "./guestReview";
import type { QuickSearchIntent } from "./quickSearchIntent";
import type { StudyPresentationMode } from "./studyPresentation";
import type { TransferExportIntent } from "./transferExport";
import type { PanelType } from "./types";

/** The surface that asked for the shared review-history window. */
export type ReviewHistorySource =
  | "review"
  | "browse"
  | "quick-search"
  | "note-editor";

/** A shell-owned overlay that can hold a Review pane's clock. */
export type ReviewOverlay = "quick-find" | "fast-add";

export interface WorkbenchEventMap {
  "resource.focused": { panelId: string; resourceId: string | null };
  // `capture` marks a refresh produced by Quick Add after it closes. A Review
  // pane ignores it so the card on screen keeps its side, answer, and clock.
  // `review` with the pane's id marks that pane's own card edit; it too
  // ignores the refresh so the edited card stays on screen and in place (its
  // importance change can otherwise reorder the stream and swap the card).
  "cards.changed": {
    source?: "capture" | "review";
    panelId?: string;
  };
  "media.changed": { mediaIds: string[]; deleted: boolean };
  // A content recycle-bin action restored or permanently deleted entries.
  "recycleBin.changed": {
    kind: "note" | "card" | "document";
    ids: string[];
    action: "restored" | "purged";
  };
  // A standalone document was created, saved, deleted, or restored.
  "documents.changed": { documentId: string };
  // A sidebar click on an already-open document asks its panel to show Preview.
  "documents.previewRequested": { documentId: string };
  // A document folder was created, renamed, moved, or deleted.
  "documentFolders.changed": Record<string, never>;
  "note.saved": { noteId: string };
  "note.deleted": { noteId: string };
  // A note-type definition or a note's type assignment changed.
  "noteTypes.changed": Record<string, never>;
  "note.editRequested": { noteId: string };
  // Opens the Notes editor on a new note; the deck, when given, is preselected.
  // `draftToken` names a short-lived Quick Note compose seed.
  "note.addRequested": { deckId: string | null; draftToken?: string | null };
  // A pane asks the shell to open Quick Add with selected study text. The
  // panel ID is the owner of the window, so a detached pane opens in place.
  "fastAdd.openRequested": {
    text: string;
    deckId: string | null;
    panelId: string | null;
  };
  // The Notes editor's Close action asks the shell to remove that pane and
  // return to the pane shown before it.
  "pane.closeRequested": { panelId: string };
  "pane.openRequested": { type: PanelType };
  // A pane moved between the grid and a detached window. Panels that bind
  // document-scoped listeners rebind them to the new owner document.
  "pane.moved": { panelId: string };
  "palette.openRequested": Record<string, never>;
  "note.edit": { noteId: string };
  // Applied by the Notes pane when Add note targets an already-open editor.
  // `draftToken`, when present, names a Quick Note compose seed to apply.
  "note.add": { deckId: string | null; draftToken?: string | null };
  // The browser's embedded editor asks the shell for its own split pane.
  "editor.detachRequested": { noteId: string };
  "settings.changed": Record<string, never>;
  "statistics.visibilityChanged": Record<string, never>;
  // Starting or resuming a set; the shell focuses Review.
  "session.started": { sessionId: string };
  // A running set was paused; no set is running unless another is resumed.
  "session.paused": { sessionId: string };
  // A set ended or completed; it cannot be resumed.
  "session.ended": { sessionId: string; status: string };
  // A set moved to the recycle bin (an active set is paused first).
  "session.deleted": { sessionId: string };
  // A recycle-bin set returned to history with its previous status.
  "session.restored": { sessionId: string };
  // A recycle-bin set was permanently removed.
  "session.purged": { sessionId: string };
  "review.submitted": {
    cardId: string;
    rating: number;
    sessionId?: string | null;
  };
  // The latest review was undone; the review no longer counts anywhere.
  "review.undone": {
    cardId: string;
    rating: number;
    sessionId?: string | null;
  };
  // The card a Review pane is displaying, including a peeked past card.
  "review.cardShown": {
    panelId: string;
    cardId: string | null;
    cardLabel?: string | null;
  };
  // A panel asks the shell to open the read-only repetition history dialog.
  "reviewHistory.openRequested": {
    cardId: string;
    cardLabel?: string | null;
    /** Review anchors the window above its pane; other surfaces use the viewport. */
    source?: ReviewHistorySource;
    /** The Review pane an Alt+H/card-actions open belongs to, when any. */
    panelId?: string;
  };
  "library.changed": { imported: number };
  "decks.changed": Record<string, never>;
  "deck.selected": { deckId: string | null };
  // An empty query scope (all fields empty) asks for the whole-collection
  // summary; a query asks for a filtered summary such as a tag.
  "overview.scopeRequested": {
    deckId: string | null;
    query: string;
    label: string | null;
    /** A Review return remembers the scope it replaced for one-step Back. */
    remember?: boolean;
    /** A presented Review hands Focus/Theater to the summary it opens. */
    presentation?: StudyPresentationMode;
  };
  // Focus or open Browse, optionally replacing its query and focusing search.
  "browse.searchRequested": BrowseSearchIntent;
  // The shell hands the request to an already-open Browse panel.
  "browse.searchIntent": BrowseSearchIntent;
  // Focus or open Browse on a fixed set of note IDs (an import result group).
  "browse.notesRequested": BrowseNotesIntent;
  // The shell hands the note-ID request to an already-open Browse panel.
  "browse.notesIntent": BrowseNotesIntent;
  // Open or focus Browse on its semantic index dialog.
  "browse.semanticIndexRequested": Record<string, never>;
  // The shell hands the dialog request to an already-open Browse panel.
  "browse.semanticIndexIntent": Record<string, never>;
  "deck.optionsRequested": { deckId: string };
  // Review asks the shell to float this card's Deck Options over the reviewer.
  "deck.optionsWindowRequested": { deckId: string; panelId: string | null };
  // The shell tells the Review pane that floated Deck Options closed, so a
  // menu that opened it can return to the same place.
  "review.deckOptionsClosed": { panelId: string };
  // The shell asks one Review pane to restart its current repetition after the
  // floating Deck Options window closed.
  "review.repetitionRestartRequested": { panelId: string };
  // A shell overlay (Quick Find or Quick Add) opened over one Review pane; its
  // clock and auto-advance freeze until the last overlay closes.
  "review.overlayOpened": { panelId: string; overlay: ReviewOverlay };
  // The overlay closed; the Review pane restores its clock and timers.
  "review.overlayClosed": { panelId: string; overlay: ReviewOverlay };
  // Quick Find confirmed a guest batch; the target Review pane runs it over
  // its held live queue without changing the queue, session, or clock.
  "review.guestBatchRequested": {
    panelId: string;
    cardIds: string[];
    mode: GuestBatchMode;
    label?: string;
  };
  // The Review pane finished or exited a guest batch and restored the live card.
  "review.guestBatchEnded": { panelId: string };
  // The command palette asks one Review pane to change its presentation.
  "review.presentationRequested": {
    panelId: string;
    mode: "normal" | "focus" | "theater";
  };
  // Ctrl/Cmd+L focused Review; a past-card comparison returns to the live card.
  "review.returnToLiveRequested": { panelId: string };
  "deck.summaryRequested": { deckId: string };
  // Focus or open the Transfer panel at Import, optionally preselecting a deck.
  "transfer.importRequested": { deckId?: string | null };
  // The shell hands the import request to an already-open Transfer panel.
  "transfer.importIntent": { deckId: string | null };
  // A pane asks the shell to open the Transfer panel at an export scope.
  "transfer.exportRequested": TransferExportIntent;
  // The shell hands the scope to an already-open Transfer panel.
  "transfer.exportIntent": TransferExportIntent;
  // The Browser's current selection, deduplicated to note IDs.
  "browse.selectionChanged": { noteIds: string[] };
  "review.requested": Record<string, never>;
  "review.scopeRequested": {
    deckId: string | null;
    label: string;
    /** A presented summary resumes Review in the same Focus/Theater mode. */
    presentation?: StudyPresentationMode;
  };
  // Focus or open Review without changing the stream scope.
  "review.focusRequested": { presentation?: StudyPresentationMode };
  // The session queue changed outside Review (for example Review ahead).
  "review.queueChanged": Record<string, never>;
  // Standard/Forced/Cram review of an explicit scope without a session.
  "review.adHocRequested": AdHocReviewRequest & {
    presentation?: StudyPresentationMode;
  };
  // Opens the assistant with a prompt and an optional card/selection context.
  "assistant.openRequested": AssistantOpenRequest;
  // Opens the AI Inbox, optionally focused on one proposal batch.
  "assistant.inboxRequested": { batchId: string | null };
  // Hands a Browse scope to the assistant's bulk-job setup.
  "assistant.bulkRequested": { noteIds: string[]; query: string };
  // Opens the related-notes panel for one source note.
  "retrieval.relatedRequested": { noteId: string | null };
  // Focus or open the middle-pane Quick Search panel.
  "quickSearch.requested": QuickSearchIntent;
  // The shell hands the request to an already-open Quick Search panel.
  "quickSearch.searchIntent": QuickSearchIntent;
  // One-line contextual help shown in the status bar; null clears it.
  "status.hint": { text: string | null };
  // The active desktop profile was renamed; the shell updates its label.
  "profile.renamed": { name: string };
  // The external backup reminder was saved, exported, snoozed, or disabled.
  "backup.reminderChanged": Record<string, never>;
  // Ask an open or newly created Settings pane to jump to a category/section.
  "settings.categoryRequested": { category: string; section?: string };
}

/** The emit half of the bus, for wrappers and components that only publish. */
export interface WorkbenchEventEmitter {
  emit<K extends keyof WorkbenchEventMap>(
    name: K,
    payload: WorkbenchEventMap[K],
  ): void;
}

type AnyHandler = (payload: unknown) => unknown;

export class WorkbenchEventBus implements WorkbenchEventEmitter {
  private readonly handlers = new Map<keyof WorkbenchEventMap, Set<AnyHandler>>();

  on<K extends keyof WorkbenchEventMap>(
    name: K,
    callback: (payload: WorkbenchEventMap[K]) => void,
  ): () => void {
    const handler: AnyHandler = (payload) =>
      callback(payload as WorkbenchEventMap[K]);
    const handlers = this.handlers.get(name) ?? new Set<AnyHandler>();
    handlers.add(handler);
    this.handlers.set(name, handlers);
    return () => {
      handlers.delete(handler);
    };
  }

  emit<K extends keyof WorkbenchEventMap>(name: K, payload: WorkbenchEventMap[K]): void {
    for (const handler of this.handlers.get(name) ?? []) {
      try {
        const result = handler(payload) as unknown;
        if (result instanceof Promise) {
          void result.catch((error: unknown) => {
            console.error(`Event handler for ${String(name)} failed`, error);
          });
        }
      } catch (error) {
        console.error(`Event handler for ${String(name)} failed`, error);
      }
    }
  }
}
