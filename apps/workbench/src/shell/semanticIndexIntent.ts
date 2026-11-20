/**
 * A one-shot request to open the Browser's semantic index dialog.
 *
 * The shell stashes this when it has to open Browse and hands it over through
 * `browse.semanticIndexIntent` when a panel is already mounted. Browse takes
 * the pending value on mount, so creation order does not matter. Transient and
 * never persisted.
 */

let pending = false;

export function setPendingSemanticIndexIntent(): void {
  pending = true;
}

export function takePendingSemanticIndexIntent(): boolean {
  const value = pending;
  pending = false;
  return value;
}
