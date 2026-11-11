/**
 * Tracks note editors with unsaved work. A profile switch restarts the app, so
 * the picker warns before discarding a draft. Every editor registers itself and
 * clears on unmount; the registry is process-local and never persisted.
 */
const dirtyEditors = new Set<string>();

export function setEditorDirty(id: string, dirty: boolean): void {
  if (dirty) {
    dirtyEditors.add(id);
  } else {
    dirtyEditors.delete(id);
  }
}

export function hasDirtyEditors(): boolean {
  return dirtyEditors.size > 0;
}
