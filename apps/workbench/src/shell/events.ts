import type { TransferExportIntent } from "./transferExport";

export interface WorkbenchEventMap {
  "resource.focused": { panelId: string; resourceId: string | null };
  "cards.changed": Record<string, never>;
  "note.saved": { noteId: string };
  "note.deleted": { noteId: string };
  "note.editRequested": { noteId: string };
  // Opens the Notes editor on a new note; the deck, when given, is preselected.
  "note.addRequested": { deckId: string | null };
  // The Notes editor's Close action asks the shell to remove that pane and
  // return to the pane shown before it.
  "pane.closeRequested": { panelId: string };
  "note.edit": { noteId: string };
  // Applied by the Notes pane when Add note targets an already-open editor.
  "note.add": { deckId: string | null };
  // The browser's embedded editor asks the shell for its own split pane.
  "editor.detachRequested": { noteId: string };
  "settings.changed": Record<string, never>;
  "statistics.visibilityChanged": Record<string, never>;
  "session.started": { sessionId: string };
  "session.ended": { sessionId: string; status: string };
  "review.submitted": { cardId: string; rating: number };
  "library.changed": { imported: number };
  "decks.changed": Record<string, never>;
  "deck.selected": { deckId: string | null };
  // null asks for the whole-collection (All Decks) summary.
  "overview.deckRequested": { deckId: string | null };
  "deck.optionsRequested": { deckId: string };
  "transfer.deckRequested": { deckId: string };
  // A pane asks the shell to open the Transfer panel at an export scope.
  "transfer.exportRequested": TransferExportIntent;
  // The shell hands the scope to an already-open Transfer panel.
  "transfer.exportIntent": TransferExportIntent;
  // The Browser's current selection, deduplicated to note IDs.
  "browse.selectionChanged": { noteIds: string[] };
  "review.requested": Record<string, never>;
  "review.scopeRequested": { deckId: string | null; label: string };
  // One-line contextual help shown in the status bar; null clears it.
  "status.hint": { text: string | null };
}

type AnyHandler = (payload: unknown) => void;

export class WorkbenchEventBus {
  private readonly handlers = new Map<keyof WorkbenchEventMap, Set<AnyHandler>>();

  on<K extends keyof WorkbenchEventMap>(
    name: K,
    callback: (payload: WorkbenchEventMap[K]) => void,
  ): () => void {
    const handler: AnyHandler = (payload) => {
      callback(payload as WorkbenchEventMap[K]);
    };
    const handlers = this.handlers.get(name) ?? new Set<AnyHandler>();
    handlers.add(handler);
    this.handlers.set(name, handlers);
    return () => {
      handlers.delete(handler);
    };
  }

  emit<K extends keyof WorkbenchEventMap>(name: K, payload: WorkbenchEventMap[K]): void {
    this.handlers.get(name)?.forEach((handler) => handler(payload));
  }
}
