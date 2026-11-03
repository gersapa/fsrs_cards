export interface WorkbenchEventMap {
  "resource.focused": { panelId: string; resourceId: string | null };
  "cards.changed": Record<string, never>;
  "note.saved": { noteId: string };
  "note.deleted": { noteId: string };
  "note.editRequested": { noteId: string };
  "note.edit": { noteId: string };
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
  "overview.deckRequested": { deckId: string };
  "deck.optionsRequested": { deckId: string };
  "transfer.deckRequested": { deckId: string };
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
