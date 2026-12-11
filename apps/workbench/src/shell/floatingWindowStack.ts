/**
 * Open-window stack for floating windows.
 *
 * Escape belongs to the most recently opened window in a document. Clicking
 * or focusing an older window brings it back to the top. The stack is pure so
 * the "only the topmost closes" rule can be unit tested without a DOM.
 */
export interface FloatingStackEntry<TDoc> {
  doc: TDoc;
  close: () => void;
}

export interface FloatingStackHandle<TDoc> {
  readonly entry: FloatingStackEntry<TDoc>;
  isTop(): boolean;
  bringToFront(): void;
  remove(): void;
}

export interface FloatingWindowStack<TDoc> {
  register(doc: TDoc, close: () => void): FloatingStackHandle<TDoc>;
}

/** The app-wide stack: Escape belongs to the topmost window in a document. */
export const documentFloatingWindowStack =
  createFloatingWindowStack<Document>();

export function createFloatingWindowStack<TDoc>(): FloatingWindowStack<TDoc> {
  const entries: Array<FloatingStackEntry<TDoc>> = [];

  const topFor = (doc: TDoc): FloatingStackEntry<TDoc> | null => {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (entry !== undefined && entry.doc === doc) {
        return entry;
      }
    }
    return null;
  };

  return {
    register(doc, close) {
      const entry: FloatingStackEntry<TDoc> = { doc, close };
      entries.push(entry);
      return {
        entry,
        isTop: () => topFor(doc) === entry,
        bringToFront: () => {
          const index = entries.indexOf(entry);
          if (index >= 0 && index !== entries.length - 1) {
            entries.splice(index, 1);
            entries.push(entry);
          }
        },
        remove: () => {
          const index = entries.indexOf(entry);
          if (index >= 0) {
            entries.splice(index, 1);
          }
        },
      };
    },
  };
}
