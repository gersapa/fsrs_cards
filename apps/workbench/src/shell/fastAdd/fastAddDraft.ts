import type { FastAddDraft } from "./fastAdd";

/**
 * Unsaved Fast Add text survives closing the dialog, but only in memory and
 * only for the profile that typed it. It is never written to localStorage:
 * card drafts are content, and a shared browser must not leak them between
 * accounts.
 */
const drafts = new Map<string, FastAddDraft>();

export function loadFastAddDraft(userId: string): FastAddDraft | null {
  const draft = drafts.get(userId);
  return draft ? { ...draft } : null;
}

export function saveFastAddDraft(userId: string, draft: FastAddDraft): void {
  drafts.set(userId, { ...draft });
}

export function clearFastAddDraft(userId: string): void {
  drafts.delete(userId);
}

/** Test seam: drop every remembered draft. */
export function resetFastAddDrafts(): void {
  drafts.clear();
}
